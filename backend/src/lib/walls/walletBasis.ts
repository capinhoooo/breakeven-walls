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

