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

async function saveSnapshot(mint: string, method: string, coverage: number, payload: object) {
  const json = canonicalJson(payload);
  const sha256 = sha256Hex(json);
  const day = startOfDay();
  return prismaQuery.snapshot.upsert({
    where: { mint_day_method: { mint, day, method } },
    create: { mint, day, method, coverage, payload: JSON.parse(json), sha256 },
    update: { coverage, payload: JSON.parse(json), sha256, attestation: null, attestTx: null },
  });
}

/** Compare our per-wallet buy totals with CoinGecko top_traders (TECH_RESEARCH 3.5 point 1). */
async function validateAgainstCoinGecko(
  mint: string,
  positions: ReturnType<typeof computePositions>,
  sources: Source[]
) {
  const res = await topTraders(mint, 'total_buy_usd_desc');
  sources.push({ path: res.path, sha256: res.sha256, fetchedAt: res.fetchedAt.toISOString() });
  const rows = res.body.data.attributes.traders
    .filter((t) => t.total_buy_usd && t.total_buy_token_amount && Number(t.total_buy_token_amount) > 0)
    .map((t) => {
      const ours = positions.get(t.address);
      const theirQty = Number(t.total_buy_token_amount);
      const theirUsd = Number(t.total_buy_usd);
      const qtyDiff = ours ? Math.abs(ours.buyQty - theirQty) / theirQty : 1;
      const usdDiff = ours ? Math.abs(ours.buyUsd - theirUsd) / theirUsd : 1;
      // Net flow (buys minus sells) is what positions use. top_traders counts gross legs, so a bot that
      // buys and sells inside one tx shows huge gross buys while its net, and ours, is zero.
      const theirNet = theirQty - Number(t.total_sell_token_amount ?? 0);
      const ourNet = ours ? ours.qty - ours.untrackedSold : 0;
      const netDiff = Math.abs(ourNet - theirNet) / theirQty;
      return { address: t.address, theirQty, ourQty: ours?.buyQty ?? 0, theirUsd, ourUsd: ours?.buyUsd ?? 0, qtyDiff, usdDiff, theirNet, ourNet, netDiff };
    });
  const within2 = rows.filter((r) => r.qtyDiff <= 0.02 && r.usdDiff <= 0.02).length;
  const within10 = rows.filter((r) => r.qtyDiff <= 0.1 && r.usdDiff <= 0.1).length;
  const netWithin2 = rows.filter((r) => r.netDiff <= 0.02).length;
  return { compared: rows.length, within2pct: within2, within10pct: within10, netWithin2pct: netWithin2, rows: rows.slice(0, 50) };
}

/** Anchor a snapshot hash on Solana (SAS). No-op when no attester key is configured. */
export async function attestSnapshot(id: string) {
  const snap = await prismaQuery.snapshot.findUniqueOrThrow({ where: { id } });
  if (snap.attestation) return snap;
  const res = await publishAttestation({
    subject: snap.mint,
    kind: 'snapshot',
    method: snap.method,
    day: Math.floor(snap.day.getTime() / 1000),
    coverageBps: Math.round(Math.min(1, Math.max(0, snap.coverage)) * 10_000),
    sha256: snap.sha256,
  });
  if (!res) return snap;
  return prismaQuery.snapshot.update({ where: { id }, data: { attestation: res.attestation, attestTx: res.signature } });
}

export const latestSnapshot = (mint: string, method?: string) =>
  prismaQuery.snapshot.findFirst({ where: { mint, ...(method ? { method } : {}) }, orderBy: { createdAt: 'desc' } });
