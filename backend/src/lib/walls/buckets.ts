// Cost-basis distribution, walls and supply to clear (TECH_RESEARCH 3.2 steps 7 and 8).

export interface HolderBasis {
  wallet: string;
  balance: number; // tokens (UI units)
  basis: number | null; // USD average cost; null = unknown (transfer in, airdrop, untracked)
  firstBuyAt: Date | null;
}

export interface Bucket {
  lo: number;
  hi: number;
  underwater: number; // supply whose basis is above the current price
  inProfit: number;
  wallets: number;
}

export interface Wall {
  lo: number;
  hi: number;
  supply: number;
  pctFloat: number;
  wallets: number;
  medianAgeDays: number | null;
  distancePct: number; // from current price to the band's lower edge
}

export interface Distribution {
  price: number;
  float: number;
  known: number; // supply with a known basis
  unknown: number;
  coverage: number; // known / float
  underwater: number;
  inProfit: number;
  buckets: Bucket[];
  walls: Wall[];
  supplyToClear: { price: number; supply: number; pctFloat: number }[];
}

const BINS = 80;
const MIN_WALL_PCT = 0.5; // a wall must hold at least 0.5% of float

const quantile = (sorted: number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))]!;

