// Moving average cost per wallet (TECH_RESEARCH 3.2 step 5).

export interface TradeLite {
  wallet: string;
  qty: number; // > 0 buy, < 0 sell
  priceUsd: number;
  ts: Date;
}

export interface Position {
  qty: number;
  cost: number;
  untrackedSold: number; // sold tokens we never saw bought (transfer or airdrop in)
  firstBuyAt: Date | null;
  buyUsd: number; // all-buys totals, for validation against CoinGecko VWAP fields
  buyQty: number;
  buys: number;
  sells: number;
}

