import { createHash } from 'node:crypto';
import { prismaQuery } from '../prisma.ts';
import { tokenPrice, topTraders } from '../coingecko/onchain.ts';
import { buildDistribution, type Distribution, type HolderBasis } from './buckets.ts';
import { computePositions, type TradeLite } from './positions.ts';
import { measureStrength, PERIOD_MS, type SupplySold } from './strength.ts';
import { buildSampled } from './sampled.ts';
import { publishAttestation } from '../solana/attest.ts';
import { reconciliation, refreshHolders } from './holdersSync.ts';
import { assignTransferBasis } from './transferBasis.ts';
import { checkCompleteness } from './completeness.ts';
import { backtestWalls } from './backtest.ts';

export interface Source {
  path: string;
  sha256: string;
  fetchedAt: string;
}

export const sha256Hex = (s: string): string => createHash('sha256').update(s).digest('hex');

// Hashes must survive a DB round trip: jsonb reorders keys, and the Prisma pg path drops digits past
// ~15 significant figures (16150006.711205998 came back as 16150006.711206, 2026-12-08). So keys are
// sorted and numbers are fixed at 12 significant digits before hashing and storing.
const SIG_DIGITS = 12;
export const canonicalJson = (v: unknown): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? JSON.stringify(Number(v.toPrecision(SIG_DIGITS))) : 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(',')}}`;
};

const startOfDay = (d = new Date()): Date => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

const HOLDER_CLASSES = ['holder', 'dev'];

export async function loadTrades(mint: string): Promise<TradeLite[]> {
  const rows = await prismaQuery.trade.findMany({
    where: { mint, anomalous: false },
    orderBy: [{ ts: 'asc' }, { block: 'asc' }],
    select: { wallet: true, qty: true, priceUsd: true, ts: true },
  });
  return rows;
}

/** Full reconstruction snapshot: needs backfilled trades; uses the RPC holder set when present. */
export async function buildFullSnapshot(mint: string) {
  await refreshHolders(mint);
  const token = await prismaQuery.token.findUniqueOrThrow({ where: { mint } });
  const trades = await loadTrades(mint);
  if (!trades.length) throw new Error('No trades stored for this token');

  const positions = computePositions(trades);
  const price = await tokenPrice(mint);
  if (price.body === null) throw new Error('No price for this token');
  const sources: Source[] = [{ path: price.path, sha256: price.sha256, fetchedAt: price.fetchedAt.toISOString() }];

  const dec = token.decimals ?? 0;
  const holderRows = token.holdersAt
    ? await prismaQuery.holder.findMany({ where: { mint, class: { in: HOLDER_CLASSES } } })
    : [];

  const basisRows: HolderBasis[] = [];
  const unknownParts: { wallet: string; qty: number }[] = [];
  let basisSources: Record<string, number> | null = null;
  let float: number;
  let balanceSource: 'rpc' | 'trades';
  if (holderRows.length && token.floatRaw) {
    // Real balances from chain; trade-implied quantity sets how much of each balance has a known basis.
    balanceSource = 'rpc';
    float = Number(BigInt(token.floatRaw)) / 10 ** dec;
    for (const h of holderRows) {
      const bal = Number(BigInt(h.amountRaw)) / 10 ** dec;
      if (bal <= 0) continue;
      const p = positions.get(h.owner);
      const knownQty = p && p.qty > 0 ? Math.min(bal, p.qty) : 0;
      if (knownQty > 0) basisRows.push({ wallet: h.owner, balance: knownQty, basis: p!.cost / p!.qty, firstBuyAt: p!.firstBuyAt });
      if (bal - knownQty > 0) unknownParts.push({ wallet: h.owner, qty: bal - knownQty });
    }
    const tradeKnown = basisRows.reduce((a, r) => a + r.balance, 0);
    const since = Math.floor((token.firstPoolAt ?? trades[0]!.ts).getTime() / 1000) - 7 * 86_400;
    const tb = await assignTransferBasis(mint, unknownParts, positions, trades, since);
    const assigned = new Map(tb.results.map((r) => [r.wallet, r]));
    for (const u of unknownParts) {
      const a = assigned.get(u.wallet);
      if (a) basisRows.push({ wallet: u.wallet, balance: a.qty, basis: a.basis, firstBuyAt: null });
      const rest = u.qty - (a?.qty ?? 0);
      if (rest > 1e-9) basisRows.push({ wallet: u.wallet, balance: rest, basis: null, firstBuyAt: null });
    }
    const inherited = tb.results.reduce((x, r) => x + r.inherited, 0);
    const market = tb.results.reduce((x, r) => x + r.market, 0);
    basisSources = {
      trades: float ? tradeKnown / float : 0,
      transferInheritedFromSender: float ? inherited / float : 0,
      transferAtMarket: float ? market / float : 0,
      walletsChecked: tb.wallets,
      transferCalls: tb.calls,
    };
  } else {
    // No holder scan yet: trade-implied positions only, excluding known pool addresses.
    balanceSource = 'trades';
    const pools = new Set((await prismaQuery.pool.findMany({ where: { mint }, select: { address: true } })).map((p) => p.address));
    for (const [wallet, p] of positions) {
      if (p.qty <= 0 || pools.has(wallet)) continue;
      basisRows.push({ wallet, balance: p.qty, basis: p.cost / p.qty, firstBuyAt: p.firstBuyAt });
    }
    float = basisRows.reduce((s, r) => s + r.balance, 0);
  }

  const distribution = buildDistribution(basisRows, price.body, float);
  const strength = measureStrength(trades);
  // Do walls stop price? Replayed from trades only, no look-ahead (see backtest.ts).
  const wallTest = backtestWalls(trades);
  const validation = await validateAgainstCoinGecko(mint, positions, sources);
  const completeness = await checkCompleteness(mint, sources).catch((err) => {
    console.warn(JSON.stringify({ level: 'warn', msg: 'completeness check failed', mint, error: err instanceof Error ? err.message : String(err) }));
    return null;
  });

  const payload = {
    version: 1,
    mint,
    method: 'avg-v1',
    mode: 'full' as const,
    balanceSource,
    generatedAt: new Date().toISOString(),
    tradeRange: { first: trades[0]!.ts.toISOString(), last: trades[trades.length - 1]!.ts.toISOString(), count: trades.length },
    backfillState: token.backfillState,
    distribution,
    // Share of float whose basis came from DEX trades vs incoming transfers (labelled in the UI).
    basisSources,
    strength,
    sellPressure: sellPressure(distribution, strength.supplySold),
    wallTest,
    validation,
    completeness,
    reconciliation: await reconciliation(mint),
    sources,
  };
  return saveSnapshot(mint, 'avg-v1', distribution.coverage, payload);
}

export async function buildSampledSnapshot(mint: string) {
  const token = await prismaQuery.token.findUnique({ where: { mint } });
  const dec = token?.decimals ?? 0;
  const floatOverride = token?.floatRaw ? Number(BigInt(token.floatRaw)) / 10 ** dec : null;
  const s = await buildSampled(mint, floatOverride);
  const payload = {
    version: 1,
    mint,
    method: 'sampled-v1',
    mode: 'sampled' as const,
    balanceSource: 'coingecko-top-wallets',
    generatedAt: new Date().toISOString(),
    distribution: s.distribution,
    excluded: s.excluded,
    supplyEstimate: s.supplyEstimate,
    sources: s.sources,
  };
  // Upsert: the token page fetches details and walls in parallel, and both may create the row.
  if (!token) await prismaQuery.token.upsert({ where: { mint }, create: { mint }, update: {} });
  return saveSnapshot(mint, 'sampled-v1', s.distribution.coverage, payload);
}

/**
 * Expected selling if price reaches each wall: wall supply x this token's measured share of supply sold
 * within 4h of a break-even touch, valued at the wall's lower edge. An estimate from history, with its CI.
 */
function sellPressure(d: Distribution, share: SupplySold) {
  if (share.touch === null) return null;
  return {
    share: share.touch,
    shareCi: share.ci,
    baseline: share.under,
    periodHours: PERIOD_MS / 3_600_000,
    walls: d.walls.map((w) => ({
      lo: w.lo,
      hi: w.hi,
      usd: w.supply * share.touch! * w.lo,
      usdCi: share.ci ? ([w.supply * share.ci[0] * w.lo, w.supply * share.ci[1] * w.lo] as [number, number]) : null,
    })),
  };
}

