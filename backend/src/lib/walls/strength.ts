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

interface DayCounts {
  t: number; // TOUCH_UP wallet-days
  ts: number; // of which sold
  u: number; // UNDER (0.9 to 1) wallet-days
  us: number;
}

export interface StrengthResult {
  enough: boolean;
  reason: string | null;
  ratio: number | null; // MH risk ratio TOUCH_UP vs UNDER
  ci: [number, number] | null;
  placebo: { up25: number | null; down20: number | null };
  pgr: number | null;
  plr: number | null;
  dispositionRatio: number | null;
  touches: number;
  touchSells: number;
  underDays: number;
  underSells: number;
  wallets: number;
  walletDays: number;
  // Sell rate by distance from break-even, 1% bins from -10% to +10% (the "selling schedule").
  schedule: { binPct: number; walletDays: number; sells: number; sellRate: number | null }[];
  parts: { main: MhParts; up25: MhParts; down20: MhParts };
  jumpPts: number | null;
  sampledWallets: boolean;
  /** Share of token supply sold within the period when price reaches the holder's break-even, vs just below it. */
  supplySold: SupplySold;
}

export interface SupplySold {
  touch: number | null; // sold qty / held qty, over break-even touches
  under: number | null; // same, holders within 25% below break-even (baseline)
  ci: [number, number] | null; // 95% CI of `touch`, periods resampled
  periods: number;
}

// MH parts are kept so ratios can be pooled exactly across tokens (strata = token-day).
export interface MhParts {
  num: number;
  den: number;
}

function mhParts(days: Map<number, DayCounts>): MhParts {
  let num = 0;
  let den = 0;
  for (const c of days.values()) {
    const n = c.t + c.u;
    if (!c.t || !c.u) continue;
    num += (c.ts * c.u) / n;
    den += (c.us * c.t) / n;
  }
  return { num, den };
}

export const mhRatio = (p: MhParts): number | null => (p.den > 0 ? p.num / p.den : null);
const mh = (days: Map<number, DayCounts>): number | null => mhRatio(mhParts(days));

function classify(prevClose: number, high: number, low: number, b: number): State {
  if (prevClose < b && high >= b) return 'TOUCH_UP';
  if (high < b) return 'UNDER';
  if (low > b) return 'PROFIT';
  return 'TOUCH_DOWN';
}

// Deterministic PRNG so the same snapshot input gives the same CI (reproducible, hashable).
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

