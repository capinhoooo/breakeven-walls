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

