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

