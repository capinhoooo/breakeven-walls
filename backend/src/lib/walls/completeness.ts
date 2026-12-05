import { prismaQuery } from '../prisma.ts';
import { poolOhlcv, tokenPools } from '../coingecko/onchain.ts';

// Completeness: our daily traded USD volume divided by the daily candle volume of the token's top
// base-side pools. We cover every pool, so a complete day reads at or above ~1; a day well below
// means trades are missing. Docs: /reference/pool-ohlcv-contract-address (day candles, limit <= 1000).

const POOLS = 3;
const MISSING_BELOW = 0.8;

export interface Completeness {
  pools: string[];
  daysCompared: number;
  medianRatio: number | null;
  /** Days where our volume is under 80% of the candles: candidates for missing trades. */
  lowDays: { day: string; ratio: number }[];
  complete: boolean;
  note: string;
}

