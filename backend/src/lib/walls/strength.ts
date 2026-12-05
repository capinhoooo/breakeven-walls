import { applyTrade, dailyBars, newPosition, type Position, type TradeLite } from './positions.ts';

// Wall strength: do wallets sell more when price returns to their break-even?
// Method: DEEP_RESEARCH.md 3.2/3.3 (Odean PGR/PLR, Mantel-Haenszel by day, placebo levels, wallet-clustered bootstrap).

type State = 'TOUCH_UP' | 'UNDER' | 'PROFIT' | 'TOUCH_DOWN';

// Memecoin daily ranges are so wide that almost every nearby wallet "touches" break-even each day,
// leaving no comparison group (seen live 2026-12-08), so the unit is a wallet-period of 4 hours.
export const PERIOD_MS = 4 * 3600_000;
const SELL_FRACTION = 0.05;
// Comparison group: underwater all period and within 25% of break-even. DEEP_RESEARCH used 10%,
// but memecoins rarely stay inside a 10% band for a whole period.
export const NEAR_UNDER = 0.75; // a sell must be >= 5% of the start-of-day position
const PLACEBOS = [1.25, 0.8] as const;
const MIN_TOUCHES = 500;
const MIN_SELLS_PER_GROUP = 30;
const MIN_WALLETS = 100;
const BOOT_ITERS = 300;
const MAX_WALLET_DAYS = 60_000_000; // keeps a snapshot run in seconds, not minutes

