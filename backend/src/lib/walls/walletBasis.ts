import { prismaQuery } from '../prisma.ts';
import { READ_ONLY } from '../../config/main-config.ts';
import { walletPnl, type WalletTokenStat } from '../coingecko/onchain.ts';
import { computePositions } from './positions.ts';
import { latestSnapshot } from './snapshot.ts';
import { walletTokenPosition } from './walletTrades.ts';

const MAX_PNL_PAGES = 3;

type Dist = { buckets?: { lo: number; hi: number; underwater: number; inProfit: number }[]; price?: number };

export interface WalletBasis {
  address: string;
  mint: string;
  coingecko: WalletTokenStat | null;
  ours: { qty: number; basis: number | null; untrackedSold: number; firstBuyAt: Date | null; buys: number; sells: number } | null;
  basis: number | null;
  basisSource: 'reconstruction-avg-cost' | 'wallet-trades-avg-cost' | 'coingecko-avg-buy-price' | null;
  price: number | null;
  /** Share of tracked supply whose basis sits above this wallet's (deeper underwater). */
  deeperPct: number | null;
  snapshotId: string | null;
  sources: { path: string; sha256: string }[];
}

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: Promise<WalletBasis> }>();

/**
 * "You are here", cached briefly: the blink verify step and its card image ask for the same wallet.
 * opts.walletTrades enables the per-wallet trade history lookup; only signature-verified callers set it.
 */
export function walletBasis(address: string, mint: string, opts: { walletTrades?: boolean } = {}): Promise<WalletBasis> {
  const key = `${address}:${mint}:${opts.walletTrades ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = computeWalletBasis(address, mint, !!opts.walletTrades);
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  if (cache.size > 2_000) cache.delete(cache.keys().next().value!);
  return value;
}

/** A wallet's own basis for a mint, placed against the latest snapshot. */
async function computeWalletBasis(address: string, mint: string, useWalletTrades: boolean): Promise<WalletBasis> {
  // CoinGecko wallet PnL (Solana supported since 2026-12-01). average_buy_price_usd is an all-buys VWAP.
  let stat: WalletTokenStat | null = null;
  const sources: { path: string; sha256: string }[] = [];
  // Wallet PnL needs a paid plan; without one the answer comes from recorded trades only (no 502 for visitors).
  for (let page = 1; !READ_ONLY && page <= MAX_PNL_PAGES && !stat; page++) {
    const res = await walletPnl(address, page);
    sources.push({ path: res.path, sha256: res.sha256 });
    const rows = res.body.data.attributes.token_stats;
    stat = rows.find((r) => r.address === mint) ?? null;
    if (rows.length < 300) break;
  }

  // Our moving-average basis, when this token has been reconstructed.
  const trades = await prismaQuery.trade.findMany({
    where: { mint, wallet: address, anomalous: false },
    orderBy: { ts: 'asc' },
    select: { wallet: true, qty: true, priceUsd: true, ts: true },
  });
  let pos = trades.length ? computePositions(trades).get(address) ?? null : null;
  let fromWalletTrades = false;
  // Token not reconstructed (or wallet absent): rebuild this wallet's own history, sells included.
  // Only when PnL shows the wallet traded the token; otherwise it is ~13 empty calls.
  if (!pos && stat && useWalletTrades) {
    try {
      const w = await walletTokenPosition(address, mint);
      if (w.position) {
        pos = w.position;
        fromWalletTrades = true;
      }
    } catch (err) {
      console.warn(JSON.stringify({ level: 'warn', msg: 'wallet trades basis failed', mint, error: err instanceof Error ? err.message : String(err) }));
    }
  }

  const snap = await latestSnapshot(mint);
  const dist = (snap?.payload as { distribution?: Dist } | undefined)?.distribution;
  const ownBasis = pos && pos.qty > 0 ? pos.cost / pos.qty : null;
  const cgBasis = stat?.average_buy_price_usd ? Number(stat.average_buy_price_usd) : null;
  const basis = ownBasis ?? (cgBasis !== null && Number.isFinite(cgBasis) && cgBasis > 0 ? cgBasis : null);

  let deeperPct: number | null = null;
  if (basis && dist?.buckets?.length) {
    let above = 0;
    let total = 0;
    for (const b of dist.buckets) {
      const s = b.underwater + b.inProfit;
      total += s;
      if (b.lo >= basis) above += s;
      else if (b.hi > basis) above += (s * (b.hi - basis)) / (b.hi - b.lo);
    }
    deeperPct = total ? (above / total) * 100 : null;
  }

  return {
    address,
    mint,
    coingecko: stat,
    ours: pos
      ? { qty: pos.qty, basis: ownBasis, untrackedSold: pos.untrackedSold, firstBuyAt: pos.firstBuyAt, buys: pos.buys, sells: pos.sells }
      : null,
    basis,
    basisSource: ownBasis !== null ? (fromWalletTrades ? 'wallet-trades-avg-cost' : 'reconstruction-avg-cost') : basis !== null ? 'coingecko-avg-buy-price' : null,
    price: dist?.price ?? null,
    deeperPct,
    snapshotId: snap?.id ?? null,
    sources,
  };
}
