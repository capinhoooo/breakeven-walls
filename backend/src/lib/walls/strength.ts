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

const hashStr = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Trades must be sorted by time and exclude anomalous rows. */
export function measureStrength(trades: TradeLite[]): StrengthResult {
  const bars = dailyBars(trades, PERIOD_MS);
  const empty: StrengthResult = {
    enough: false,
    reason: 'No trade history',
    ratio: null,
    ci: null,
    placebo: { up25: null, down20: null },
    pgr: null,
    plr: null,
    dispositionRatio: null,
    touches: 0,
    touchSells: 0,
    underDays: 0,
    underSells: 0,
    wallets: 0,
    walletDays: 0,
    schedule: [],
    jumpPts: null,
    sampledWallets: false,
    supplySold: { touch: null, under: null, ci: null, periods: 0 },
    parts: { main: { num: 0, den: 0 }, up25: { num: 0, den: 0 }, down20: { num: 0, den: 0 } },
  };
  if (bars.length < 3) return empty;

  // Bound runtime on very large tokens with a stable hash sample of wallets.
  const walletCount = new Set(trades.map((t) => t.wallet)).size;
  const keepRatio = Math.min(1, MAX_WALLET_DAYS / Math.max(1, walletCount * bars.length));
  const keep = (w: string) => keepRatio >= 1 || hashStr(w) / 4294967296 < keepRatio;

  const firstDay = bars[0]!.day;
  const tradesByDay = new Map<number, TradeLite[]>();
  for (const t of trades) {
    if (!keep(t.wallet)) continue;
    const d = Math.floor(t.ts.getTime() / PERIOD_MS);
    const arr = tradesByDay.get(d);
    if (arr) arr.push(t);
    else tradesByDay.set(d, [t]);
  }

  const positions = new Map<string, Position>();
  const main = new Map<number, DayCounts>();
  const placebo = PLACEBOS.map(() => new Map<number, DayCounts>());
  // Per-wallet rows for the cluster bootstrap: [dayIndex, isTouch, sold]
  const walletRows = new Map<string, number[]>();
  const sched = Array.from({ length: 20 }, () => ({ n: 0, s: 0 }));
  // Per period: held and sold qty for touches and for the near-under baseline (supply-weighted sell share).
  const supply = new Map<number, { th: number; ts: number; uh: number; us: number }>();
  let profitDays = 0, profitSells = 0, underAll = 0, underAllSells = 0, walletDays = 0;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    const todays = tradesByDay.get(bar.day) ?? [];

    if (i > 0) {
      const prevClose = bars[i - 1]!.close;
      const soldToday = new Map<string, number>();
      for (const t of todays) if (t.qty < 0) soldToday.set(t.wallet, (soldToday.get(t.wallet) ?? 0) - t.qty);

      for (const [w, p] of positions) {
        if (p.qty <= 0) continue;
        walletDays++;
        const b = p.cost / p.qty;
        const sold = (soldToday.get(w) ?? 0) >= SELL_FRACTION * p.qty;

        const st = classify(prevClose, bar.high, bar.low, b);
        if (st === 'PROFIT') {
          profitDays++;
          if (sold) profitSells++;
        } else if (st === 'UNDER') {
          underAll++;
          if (sold) underAllSells++;
        }
        const nearUnder = st === 'UNDER' && bar.close / b >= NEAR_UNDER;
        if (st === 'TOUCH_UP' || nearUnder) {
          let c = main.get(bar.day);
          if (!c) main.set(bar.day, (c = { t: 0, ts: 0, u: 0, us: 0 }));
          const isTouch = st === 'TOUCH_UP';
          let q = supply.get(bar.day);
          if (!q) supply.set(bar.day, (q = { th: 0, ts: 0, uh: 0, us: 0 }));
          const soldQty = Math.min(soldToday.get(w) ?? 0, p.qty);
          if (isTouch) (q.th += p.qty), (q.ts += soldQty);
          else (q.uh += p.qty), (q.us += soldQty);
          if (isTouch) {
            c.t++;
            if (sold) c.ts++;
          } else {
            c.u++;
            if (sold) c.us++;
          }
          let rows = walletRows.get(w);
          if (!rows) walletRows.set(w, (rows = []));
          rows.push(bar.day - firstDay, isTouch ? 1 : 0, sold ? 1 : 0);
        }

        PLACEBOS.forEach((k, j) => {
          const s2 = classify(prevClose, bar.high, bar.low, b * k);
          if (s2 !== 'TOUCH_UP' && !(s2 === 'UNDER' && bar.close / (b * k) >= NEAR_UNDER)) return;
          const m = placebo[j]!;
          let c = m.get(bar.day);
          if (!c) m.set(bar.day, (c = { t: 0, ts: 0, u: 0, us: 0 }));
          if (s2 === 'TOUCH_UP') {
            c.t++;
            if (sold) c.ts++;
          } else {
            c.u++;
            if (sold) c.us++;
          }
        });

        const x = bar.close / b - 1;
        if (x >= -0.1 && x < 0.1) {
          const bin = Math.floor((x + 0.1) * 100);
          const s = sched[Math.min(19, Math.max(0, bin))]!;
          s.n++;
          if (sold) s.s++;
        }
      }
    }

    for (const t of todays) {
      let p = positions.get(t.wallet);
      if (!p) positions.set(t.wallet, (p = newPosition()));
      applyTrade(p, t);
    }
  }

  let touches = 0, touchSells = 0, underDays = 0, underSells = 0;
  for (const c of main.values()) {
    touches += c.t;
    touchSells += c.ts;
    underDays += c.u;
    underSells += c.us;
  }
  const touchWallets = [...walletRows.values()].filter((r) => {
    for (let i = 1; i < r.length; i += 3) if (r[i] === 1) return true;
    return false;
  }).length;

  const ratio = mh(main);
  const schedule = sched.map((s, i) => ({ binPct: i - 10, walletDays: s.n, sells: s.s, sellRate: s.n ? s.s / s.n : null }));
  const below = schedule[9]!.sellRate;
  const above = schedule[10]!.sellRate;
  const pgr = profitDays ? profitSells / profitDays : null;
  const plr = underAll ? underAllSells / underAll : null;

  let reason: string | null = null;
  if (touches < MIN_TOUCHES) reason = `Only ${touches} break-even touches (need ${MIN_TOUCHES})`;
  else if (touchSells < MIN_SELLS_PER_GROUP || underSells < MIN_SELLS_PER_GROUP) reason = 'Too few sells to compare';
  else if (touchWallets < MIN_WALLETS) reason = `Only ${touchWallets} wallets touched break-even (need ${MIN_WALLETS})`;
  const enough = reason === null && ratio !== null;

  return {
    enough,
    reason,
    ratio,
    ci: enough ? bootstrapCI(walletRows, bars.length) : null,
    placebo: { up25: mh(placebo[0]!), down20: mh(placebo[1]!) },
    pgr,
    plr,
    dispositionRatio: pgr !== null && plr ? pgr / plr : null,
    touches,
    touchSells,
    underDays,
    underSells,
    wallets: touchWallets,
    walletDays,
    schedule,
    jumpPts: below !== null && above !== null ? (above - below) * 100 : null,
    sampledWallets: keepRatio < 1,
    supplySold: supplyShare(supply),
    parts: { main: mhParts(main), up25: mhParts(placebo[0]!), down20: mhParts(placebo[1]!) },
  };
}

/** Supply-weighted sell share with a period-resampled CI (deterministic seed, so snapshots stay reproducible). */
function supplyShare(periods: Map<number, { th: number; ts: number; uh: number; us: number }>): SupplySold {
  const rows = [...periods.values()].filter((r) => r.th > 0);
  let th = 0, ts = 0, uh = 0, us = 0;
  for (const r of periods.values()) (th += r.th), (ts += r.ts), (uh += r.uh), (us += r.us);
  const touch = th > 0 ? ts / th : null;
  const under = uh > 0 ? us / uh : null;
  if (rows.length < 20 || touch === null) return { touch, under, ci: null, periods: rows.length };
  const rand = mulberry32(rows.length * 104729 + 17);
  const stats: number[] = [];
  for (let it = 0; it < BOOT_ITERS; it++) {
    let h = 0, sd = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[Math.floor(rand() * rows.length)]!;
      h += r.th;
      sd += r.ts;
    }
    if (h > 0) stats.push(sd / h);
  }
  stats.sort((a, b) => a - b);
  return { touch, under, ci: [stats[Math.floor(stats.length * 0.025)]!, stats[Math.floor(stats.length * 0.975) - 1]!], periods: rows.length };
}

/** Resample wallets with replacement, recompute the MH ratio, take the 2.5 and 97.5 percentiles. */
function bootstrapCI(walletRows: Map<string, number[]>, nDays: number): [number, number] | null {
  const rows = [...walletRows.values()];
  const n = rows.length;
  if (n < 2) return null;
  const rand = mulberry32(n * 7919 + nDays);
  const t = new Float64Array(nDays), ts = new Float64Array(nDays), u = new Float64Array(nDays), us = new Float64Array(nDays);
  const weights = new Uint32Array(n);
  const stats: number[] = [];

  for (let it = 0; it < BOOT_ITERS; it++) {
    weights.fill(0);
    for (let i = 0; i < n; i++) weights[Math.floor(rand() * n)]!++;
    t.fill(0); ts.fill(0); u.fill(0); us.fill(0);
    for (let w = 0; w < n; w++) {
      const k = weights[w]!;
      if (!k) continue;
      const r = rows[w]!;
      for (let i = 0; i < r.length; i += 3) {
        const d = r[i]!;
        if (r[i + 1]) {
          t[d]! += k;
          if (r[i + 2]) ts[d]! += k;
        } else {
          u[d]! += k;
          if (r[i + 2]) us[d]! += k;
        }
      }
    }
    let num = 0, den = 0;
    for (let d = 0; d < nDays; d++) {
      const tot = t[d]! + u[d]!;
      if (!t[d] || !u[d]) continue;
      num += (ts[d]! * u[d]!) / tot;
      den += (us[d]! * t[d]!) / tot;
    }
    if (den > 0) stats.push(num / den);
  }
  if (stats.length < BOOT_ITERS * 0.9) return null;
  stats.sort((a, b) => a - b);
  return [stats[Math.floor(stats.length * 0.025)]!, stats[Math.floor(stats.length * 0.975) - 1]!];
}
