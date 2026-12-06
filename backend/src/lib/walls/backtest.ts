import { buildDistribution, type HolderBasis } from './buckets.ts';
import { applyTrade, dailyBars, newPosition, type Position, type TradeLite } from './positions.ts';
import type { MhParts } from './strength.ts';

// Do walls stop price? Replays trades; at each daily decision point rebuilds holder positions from
// trades only (no look-ahead), finds walls with the production distribution, then follows price.
// When price first touches a level within the horizon, the next 24 h decide: rejected (closes 5%
// below) or broken (closes 3% above). Wall levels are compared with thin levels (in-range, non-wall
// bins below the median underwater supply at that moment) on the same token and day: same price path.
// Limitation: historical holdings come from trades; transfers between wallets are not included.

const PERIOD_MS = 4 * 3_600_000;
const BARS_PER_DAY = 6;
const WARMUP_BARS = 7 * BARS_PER_DAY;
const HORIZON_BARS = 7 * BARS_PER_DAY;
const RESOLVE_BARS = BARS_PER_DAY;
const MIN_ABOVE = 1.02;
const MAX_ABOVE = 1.5;
const BREAK = 1.03;
const REJECT = 0.95;

export type LevelOutcome = 'untouched' | 'rejected' | 'broken' | 'stalled';

export interface BacktestResult {
  decisions: number;
  wall: Record<LevelOutcome, number>;
  thin: Record<LevelOutcome, number>;
  /** Mantel-Haenszel parts for P(rejected | resolved touch), wall vs thin, stratified by decision. */
  parts: MhParts;
  /** The largest real wall touches, as the wall looked at the time (no look-ahead in which holders count). */
  caseFiles: CaseFile[];
}

export interface CaseFile {
  seenAt: string; // decision point when the wall was measured
  touchedAt: string; // start of the 4h period price first reached it
  lo: number;
  hi: number;
  supply: number;
  pctFloat: number;
  holders: number;
  sellers: number; // wall holders who sold >= 5% of their position in the touch period
  tokensSold: number;
  usdSold: number; // tokens sold x wall lower edge
  soldShare: number; // tokensSold / supply
  outcome: LevelOutcome;
  change24h: number | null; // close 24h after the touch vs the wall's lower edge
  path: { t: string; c: number }[]; // closes around the touch, for a replay chart
}

const MAX_CASES = 3;
const PATH_BEFORE = 3 * BARS_PER_DAY;
const PATH_AFTER = 3 * BARS_PER_DAY;

export function touchIndex(bars: { high: number }[], from: number, level: number): number | null {
  for (let j = from + 1; j < Math.min(bars.length, from + 1 + HORIZON_BARS); j++) if (bars[j]!.high >= level) return j;
  return null;
}

const empty = (): Record<LevelOutcome, number> => ({ untouched: 0, rejected: 0, broken: 0, stalled: 0 });

export function outcomeAt(bars: { high: number; close: number }[], from: number, level: number): LevelOutcome {
  for (let j = from + 1; j < Math.min(bars.length, from + 1 + HORIZON_BARS); j++) {
    if (bars[j]!.high < level) continue;
    for (let k = j; k < Math.min(bars.length, j + RESOLVE_BARS); k++) {
      if (bars[k]!.close >= level * BREAK) return 'broken';
      if (bars[k]!.close <= level * REJECT) return 'rejected';
    }
    return 'stalled';
  }
  return 'untouched';
}

export function backtestWalls(trades: TradeLite[]): BacktestResult {
  const bars = dailyBars(trades, PERIOD_MS);
  const res: BacktestResult = { decisions: 0, wall: empty(), thin: empty(), parts: { num: 0, den: 0 }, caseFiles: [] };
  if (bars.length < WARMUP_BARS + BARS_PER_DAY) return res;

  const positions = new Map<string, Position>();
  const candidates_: Candidate[] = [];
  let ti = 0;
  const firstBar = bars[0]!.day;
  for (let i = 0; i < bars.length - 1; i++) {
    const end = (bars[i]!.day + 1) * PERIOD_MS;
    while (ti < trades.length && trades[ti]!.ts.getTime() < end) {
      const t = trades[ti++]!;
      let p = positions.get(t.wallet);
      if (!p) positions.set(t.wallet, (p = newPosition()));
      applyTrade(p, t);
    }
    if (i < WARMUP_BARS || (bars[i]!.day - firstBar) % BARS_PER_DAY !== BARS_PER_DAY - 1) continue;

    const price = bars[i]!.close;
    const holders: HolderBasis[] = [];
    let float = 0;
    for (const [wallet, p] of positions) {
      if (p.qty <= 0) continue;
      holders.push({ wallet, balance: p.qty, basis: p.cost / p.qty, firstBuyAt: p.firstBuyAt });
      float += p.qty;
    }
    if (!float) continue;
    const dist = buildDistribution(holders, price, float);
    const inRange = (x: number) => x >= price * MIN_ABOVE && x <= price * MAX_ABOVE;
    const wallLevels = dist.walls.filter((w) => inRange(w.lo)).map((w) => w.lo);
    const inWall = (x: number) => dist.walls.some((w) => x >= w.lo && x < w.hi);
    const candidates = dist.buckets.filter((b) => inRange(b.lo) && !inWall(b.lo));
    const med = [...candidates].map((b) => b.underwater).sort((x, y) => x - y)[candidates.length >> 1] ?? 0;
    const thinLevels = candidates.filter((b) => b.underwater < med).map((b) => b.lo);
    // Case files don't need a thin comparison level, so they are collected before that gate.
    for (const L of wallLevels) {
      const o = outcomeAt(bars, i, L);
      if (o === 'untouched') continue;
      considerCase(candidates_, { i, j: touchIndex(bars, i, L)!, wall: dist.walls.find((x) => x.lo === L)!, outcome: o, holders });
    }
    if (!wallLevels.length || !thinLevels.length) continue;
    res.decisions++;

    let a = 0, n1 = 0, b = 0, n2 = 0;
    for (const L of wallLevels) {
      const o = outcomeAt(bars, i, L);
      res.wall[o]++;
      if (o === 'rejected' || o === 'broken') (n1++, o === 'rejected' && a++);
    }
    for (const L of thinLevels) {
      const o = outcomeAt(bars, i, L);
      res.thin[o]++;
      if (o === 'rejected' || o === 'broken') (n2++, o === 'rejected' && b++);
    }
    const N = n1 + n2;
    if (n1 && n2) {
      res.parts.num += (a * n2) / N;
      res.parts.den += (b * n1) / N;
    }
  }
  res.caseFiles = finishCases(candidates_, bars, trades);
  return res;
}

interface Candidate {
  i: number;
  j: number;
  wall: { lo: number; hi: number; supply: number; pctFloat: number };
  outcome: LevelOutcome;
  usd: number;
  members: Map<string, number>; // wallet -> qty held at the decision point
}

// Keeps the largest touches by wall value; one per touch period, so a wall seen on several days counts once.
function considerCase(
  list: Candidate[],
  c: { i: number; j: number; wall: Candidate['wall']; outcome: LevelOutcome; holders: HolderBasis[] }
): void {
  const usd = c.wall.supply * c.wall.lo;
  const same = list.findIndex((x) => x.j === c.j || Math.abs(x.j - c.j) < BARS_PER_DAY && x.wall.lo === c.wall.lo);
  if (same >= 0 && list[same]!.usd >= usd) return;
  if (same < 0 && list.length >= MAX_CASES * 3 && usd <= list[list.length - 1]!.usd) return;
  const members = new Map<string, number>();
  for (const h of c.holders) if (h.basis !== null && h.basis >= c.wall.lo && h.basis < c.wall.hi) members.set(h.wallet, h.balance);
  const entry: Candidate = { i: c.i, j: c.j, wall: c.wall, outcome: c.outcome, usd, members };
  if (same >= 0) list[same] = entry;
  else list.push(entry);
  list.sort((x, y) => y.usd - x.usd);
  if (list.length > MAX_CASES * 3) list.length = MAX_CASES * 3;
}

function finishCases(list: Candidate[], bars: { day: number; close: number }[], trades: TradeLite[]): CaseFile[] {
  const picked = list.slice(0, MAX_CASES);
  if (!picked.length) return [];
  const iso = (bar: number) => new Date(bars[bar]!.day * PERIOD_MS).toISOString();
  const sold = picked.map(() => new Map<string, number>());
  const touchDays = new Map<number, number[]>();
  picked.forEach((c, k) => touchDays.set(bars[c.j]!.day, [...(touchDays.get(bars[c.j]!.day) ?? []), k]));
  for (const t of trades) {
    if (t.qty >= 0) continue;
    const ks = touchDays.get(Math.floor(t.ts.getTime() / PERIOD_MS));
    if (!ks) continue;
    for (const k of ks) if (picked[k]!.members.has(t.wallet)) sold[k]!.set(t.wallet, (sold[k]!.get(t.wallet) ?? 0) - t.qty);
  }
  return picked.map((c, k) => {
    let tokensSold = 0;
    let sellers = 0;
    for (const [w, q] of sold[k]!) {
      const held = c.members.get(w)!;
      tokensSold += Math.min(q, held);
      if (q >= 0.05 * held) sellers++;
    }
    const after = bars[Math.min(bars.length - 1, c.j + BARS_PER_DAY)];
    const from = Math.max(0, c.j - PATH_BEFORE);
    return {
      seenAt: iso(c.i),
      touchedAt: iso(c.j),
      lo: c.wall.lo,
      hi: c.wall.hi,
      supply: c.wall.supply,
      pctFloat: c.wall.pctFloat,
      holders: c.members.size,
      sellers,
      tokensSold,
      usdSold: tokensSold * c.wall.lo,
      soldShare: c.wall.supply ? tokensSold / c.wall.supply : 0,
      outcome: c.outcome,
      change24h: c.j + BARS_PER_DAY < bars.length && after ? after.close / c.wall.lo - 1 : null,
      path: bars.slice(from, Math.min(bars.length, c.j + PATH_AFTER + 1)).map((b) => ({ t: new Date(b.day * PERIOD_MS).toISOString(), c: b.close })),
    };
  });
}
