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

export const newPosition = (): Position => ({
  qty: 0,
  cost: 0,
  untrackedSold: 0,
  firstBuyAt: null,
  buyUsd: 0,
  buyQty: 0,
  buys: 0,
  sells: 0,
});

export function applyTrade(p: Position, t: TradeLite): void {
  if (t.qty > 0) {
    p.qty += t.qty;
    p.cost += t.qty * t.priceUsd;
    p.buyUsd += t.qty * t.priceUsd;
    p.buyQty += t.qty;
    p.buys++;
    if (!p.firstBuyAt) p.firstBuyAt = t.ts;
    return;
  }
  const q = -t.qty;
  const matched = Math.min(q, p.qty);
  if (matched > 0) {
    p.cost -= (p.cost * matched) / p.qty;
    p.qty -= matched;
  }
  p.untrackedSold += q - matched;
  p.sells++;
  // Float noise from repeated partial sells.
  if (p.qty < 1e-9) {
    p.qty = 0;
    p.cost = 0;
  }
}

/** Trades must be sorted by time. */
export function computePositions(trades: TradeLite[]): Map<string, Position> {
  const map = new Map<string, Position>();
  for (const t of trades) {
    let p = map.get(t.wallet);
    if (!p) map.set(t.wallet, (p = newPosition()));
    applyTrade(p, t);
  }
  return map;
}

export const basis = (p: Position): number | null => (p.qty > 0 ? p.cost / p.qty : null);

export interface DayBar {
  day: number; // period index since epoch
  high: number;
  low: number;
  close: number;
  traded: boolean;
}

/** Bars of `periodMs` from our own (non-anomalous) trades; gaps carry the last close forward. */
export function dailyBars(trades: TradeLite[], periodMs = 86_400_000): DayBar[] {
  if (!trades.length) return [];
  const byDay = new Map<number, DayBar>();
  for (const t of trades) {
    const d = Math.floor(t.ts.getTime() / periodMs);
    const b = byDay.get(d);
    if (!b) byDay.set(d, { day: d, high: t.priceUsd, low: t.priceUsd, close: t.priceUsd, traded: true });
    else {
      if (t.priceUsd > b.high) b.high = t.priceUsd;
      if (t.priceUsd < b.low) b.low = t.priceUsd;
      b.close = t.priceUsd;
    }
  }
  const first = Math.floor(trades[0]!.ts.getTime() / periodMs);
  const last = Math.floor(trades[trades.length - 1]!.ts.getTime() / periodMs);
  const out: DayBar[] = [];
  let prevClose = trades[0]!.priceUsd;
  for (let d = first; d <= last; d++) {
    const b = byDay.get(d) ?? { day: d, high: prevClose, low: prevClose, close: prevClose, traded: false };
    out.push(b);
    prevClose = b.close;
  }
  return out;
}
