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

