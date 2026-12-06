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

