import { prismaQuery } from '../prisma.ts';
import { canonicalJson, sha256Hex } from './snapshot.ts';
import { mhRatio, type MhParts, type StrengthResult } from './strength.ts';
import type { Distribution } from './buckets.ts';
import { publishAttestation } from '../solana/attest.ts';

// Weekly "Walls Report" (TECH_RESEARCH 6.5, DEEP_RESEARCH 8.1 #1, #6, #7, #9).
// Issue content is generated only from stored snapshots; nothing is typed by hand.

interface FullPayload {
  mint: string;
  distribution: Distribution;
  strength: StrengthResult;
  tradeRange: { count: number };
  validation?: { compared: number; within2pct: number; netWithin2pct?: number } | null;
  wallTest?: WallTest;
}

export const isoWeek = (d = new Date()): string => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(week).padStart(2, '0')}`;
};

const sum = (xs: MhParts[]): MhParts => xs.reduce((a, b) => ({ num: a.num + b.num, den: a.den + b.den }), { num: 0, den: 0 });
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

// Deterministic so the same inputs always produce the same report hash.
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A reconstruction joins the pooled study only if it validates against CoinGecko top_traders.
export const MIN_VALIDATED_SHARE = 0.8;
const MIN_COMPARED = 20;

type Validation = { compared: number; within2pct: number; netWithin2pct?: number } | null | undefined;

// Net-flow agreement when available (robust to same-tx bot round trips), else gross buys.
const validatedCount = (v: NonNullable<Validation>): number => v.netWithin2pct ?? v.within2pct;

export const validationPasses = (v: Validation): boolean =>
  !!v && v.compared >= MIN_COMPARED && validatedCount(v) / v.compared >= MIN_VALIDATED_SHARE;

/** Pooled MH over token-day strata; CI by resampling whole tokens (tokens are the independent units). */
type WallTest = { decisions: number; parts: { num: number; den: number }; wall: Record<string, number>; thin: Record<string, number> } | null | undefined;

export function pooledStudy(rows: { mint: string; symbol: string | null; s: StrengthResult; validation?: Validation; wallTest?: WallTest; truncated?: boolean }[]) {
  const measured = rows.filter((r) => r.s.parts && r.s.parts.main.den > 0);
  // Rows without a validation field (unit tests, legacy callers) are not gated.
  // Truncated = backfill stopped at the trade cap, so recent trades and today's holders are missing.
  const usable = measured.filter((r) => !r.truncated && (r.validation === undefined || validationPasses(r.validation)));
  const excluded = measured
    .filter((r) => !usable.includes(r))
    .map((r) => ({ mint: r.mint, symbol: r.symbol, reason: r.truncated ? 'history truncated at the trade cap' : `validation ${r.validation ? validatedCount(r.validation) : 0}/${r.validation?.compared ?? 0} top traders within 2% (${r.validation?.netWithin2pct !== undefined ? 'net flow' : 'gross buys'}), below ${MIN_VALIDATED_SHARE * 100}%` }));
  const main = sum(usable.map((r) => r.s.parts.main));
  const rand = seeded(usable.length * 104_729 + Math.round(main.num * 1000));
  // Break-even-specific effect: the real level against the -20% placebo, which shares the same
  // "closer to even sells more" gradient. Jump: sell rate in the first bin at/above break-even vs the bin below.
  const excessOf = (rs: typeof usable) => {
    const m = mhRatio(sum(rs.map((r) => r.s.parts.main)));
    const p = mhRatio(sum(rs.map((r) => r.s.parts.down20)));
    return m !== null && p ? m / p : null;
  };
  const jumpOf = (rs: typeof usable) => {
    let n0 = 0, s0 = 0, n1 = 0, s1 = 0;
    for (const r of rs) {
      const a = r.s.schedule[9];
      const b = r.s.schedule[10];
      if (a) (n0 += a.walletDays), (s0 += a.sells);
      if (b) (n1 += b.walletDays), (s1 += b.sells);
    }
    return n0 && n1 && s0 ? s1 / n1 / (s0 / n0) : null;
  };
  // Wall test: P(price rejected | touched) at wall levels vs thin levels on the same token-day.
  const wallTestOf = (rs: typeof usable) => {
    const ps = rs.map((r) => r.wallTest?.parts).filter((p): p is { num: number; den: number } => !!p && p.den > 0);
    const num = ps.reduce((a, p) => a + p.num, 0);
    const den = ps.reduce((a, p) => a + p.den, 0);
    return den > 0 ? num / den : null;
  };
  // Share of supply sold within 4h of a break-even touch vs holders just below; equal weight per token.
  const supplyOf = (rs: typeof usable) => {
    const xs = rs.map((r) => r.s.supplySold).filter((x) => x && x.touch !== null && x.under !== null);
    if (!xs.length) return null;
    return { touch: xs.reduce((a, x) => a + x!.touch!, 0) / xs.length, under: xs.reduce((a, x) => a + x!.under!, 0) / xs.length, tokens: xs.length };
  };
  const supplyBoots: number[] = [];
  const wallBoots: number[] = [];
  const boots: number[] = [];
  const excessBoots: number[] = [];
  const jumpBoots: number[] = [];
  for (let i = 0; i < 2000 && usable.length >= 5; i++) {
    const pick = Array.from({ length: usable.length }, () => usable[Math.floor(rand() * usable.length)]!);
    const r = mhRatio(sum(pick.map((x) => x.s.parts.main)));
    if (r !== null) boots.push(r);
    const e = excessOf(pick);
    if (e !== null) excessBoots.push(e);
    const j = jumpOf(pick);
    if (j !== null) jumpBoots.push(j);
    const w = wallTestOf(pick);
    if (w !== null) wallBoots.push(w);
    const sp = supplyOf(pick);
    if (sp && sp.under > 0) supplyBoots.push(sp.touch / sp.under);
  }
  const ci95 = (xs: number[]): [number, number] | null => {
    if (xs.length < 1000) return null;
    xs.sort((a, b) => a - b);
    return [xs[Math.floor(xs.length * 0.025)]!, xs[Math.floor(xs.length * 0.975) - 1]!];
  };
  boots.sort((a, b) => a - b);
  const schedule = Array.from({ length: 20 }, (_, i) => {
    let n = 0;
    let s = 0;
    for (const r of usable) {
      const b = r.s.schedule[i];
      if (b) {
        n += b.walletDays;
        s += b.sells;
      }
    }
    return { binPct: i - 10, walletDays: n, sellRate: n ? s / n : null };
  });
  const below = schedule[9]!.sellRate;
  const above = schedule[10]!.sellRate;
  return {
    tokens: usable.length,
    excluded,
    gate: { minValidatedShare: MIN_VALIDATED_SHARE, minCompared: MIN_COMPARED },
    ratio: mhRatio(main),
    ci: boots.length >= 1000 ? ([boots[Math.floor(boots.length * 0.025)]!, boots[Math.floor(boots.length * 0.975) - 1]!] as [number, number]) : null,
    placebo: { up25: mhRatio(sum(usable.map((r) => r.s.parts.up25))), down20: mhRatio(sum(usable.map((r) => r.s.parts.down20))) },
    touches: usable.reduce((a, r) => a + r.s.touches, 0),
    touchSells: usable.reduce((a, r) => a + r.s.touchSells, 0),
    wallets: usable.reduce((a, r) => a + r.s.wallets, 0),
    schedule,
    jumpPts: below !== null && above !== null ? (above - below) * 100 : null,
    /** Real break-even vs the -20% placebo level, CI by resampling tokens. */
    excessOverPlacebo: { ratio: excessOf(usable), ci: ci95(excessBoots), tokensAbove1: usable.filter((r) => (excessOf([r]) ?? 0) > 1).length },
    /** Sell rate in the first 1% bin at/above break-even divided by the bin just below, CI by resampling tokens. */
    jumpAtBreakEven: { ratio: jumpOf(usable), ci: ci95(jumpBoots) },
    /** Backtest: rejection rate at walls over thin levels, same token-day (MH), CI by resampling tokens. */
    wallTest: (() => {
      const tally = (k: 'wall' | 'thin') => {
        let rej = 0, res = 0;
        for (const r of usable) {
          const g = r.wallTest?.[k];
          if (g) (rej += g.rejected ?? 0), (res += (g.rejected ?? 0) + (g.broken ?? 0));
        }
        return { rejected: rej, resolved: res, rate: res ? rej / res : null };
      };
      return { ratio: wallTestOf(usable), ci: ci95(wallBoots), wall: tally('wall'), thin: tally('thin'), tokens: usable.filter((r) => (r.wallTest?.parts.den ?? 0) > 0).length };
    })(),
    /** Mean per-token share of held supply sold within 4h when price reaches break-even, vs just below; ratio CI by resampling tokens. */
    supplySold: (() => {
      const sp = supplyOf(usable);
      return sp ? { ...sp, ratio: sp.under > 0 ? sp.touch / sp.under : null, ci: ci95(supplyBoots) } : null;
    })(),
    perToken: usable
      .map((r) => ({ mint: r.mint, symbol: r.symbol, ratio: r.s.ratio, ci: r.s.ci, enough: r.s.enough, touches: r.s.touches }))
      .sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0)),
  };
}

export async function buildWeeklyReport(now = new Date()) {
  const week = isoWeek(now);
  const tokens = await prismaQuery.token.findMany({ where: { curated: true }, select: { mint: true, symbol: true, launchpad: true, backfillState: true } });

  const rows: { mint: string; symbol: string | null; launchpad: string | null; backfillState: string; snapId: string; sha256: string; p: FullPayload; prev: FullPayload | null }[] = [];
  for (const t of tokens) {
    const snap = await prismaQuery.snapshot.findFirst({ where: { mint: t.mint, method: 'avg-v1' }, orderBy: { day: 'desc' } });
    if (!snap) continue;
    const prev = await prismaQuery.snapshot.findFirst({
      where: { mint: t.mint, method: 'avg-v1', day: { lte: new Date(snap.day.getTime() - 6 * 86_400_000) } },
      orderBy: { day: 'desc' },
    });
    rows.push({ ...t, snapId: snap.id, sha256: snap.sha256, p: snap.payload as unknown as FullPayload, prev: (prev?.payload as unknown as FullPayload) ?? null });
  }
  if (!rows.length) throw new Error('No full snapshots to report on');

  const study = pooledStudy(rows.map((r) => ({ mint: r.mint, symbol: r.symbol, s: r.p.strength, validation: r.p.validation ?? null, wallTest: r.p.wallTest ?? null, truncated: r.backfillState === 'capped' })));

  // Biggest walls within 30% above price.
  const nearWalls = rows
    .flatMap((r) => r.p.distribution.walls.filter((w) => w.distancePct <= 30).map((w) => ({ mint: r.mint, symbol: r.symbol, ...w })))
    .sort((a, b) => b.pctFloat - a.pctFloat)
    .slice(0, 10);

  // Walls from last week's snapshot that price has since moved through.
  const cleared = rows.flatMap((r) =>
    (r.prev?.distribution.walls ?? [])
      .filter((w) => r.p.distribution.price > w.hi)
      .map((w) => ({ mint: r.mint, symbol: r.symbol, lo: w.lo, hi: w.hi, pctFloat: w.pctFloat, priceNow: r.p.distribution.price }))
  );

  const underwaterShare = (d: Distribution) => (d.underwater + d.inProfit > 0 ? d.underwater / (d.underwater + d.inProfit) : null);
  const cohorts = new Map<string, { tokens: number; underwater: number[]; strength: number[] }>();
  for (const r of rows) {
    const k = r.launchpad ?? 'unknown';
    const c = cohorts.get(k) ?? { tokens: 0, underwater: [], strength: [] };
    c.tokens++;
    const u = underwaterShare(r.p.distribution);
    if (u !== null) c.underwater.push(u);
    if (r.p.strength.enough && r.p.strength.ratio !== null) c.strength.push(r.p.strength.ratio);
    cohorts.set(k, c);
  }
  const launchpads = [...cohorts.entries()]
    .map(([dex, c]) => ({ dex, tokens: c.tokens, medianUnderwaterPct: median(c.underwater) !== null ? median(c.underwater)! * 100 : null, medianStrength: median(c.strength) }))
    .sort((a, b) => b.tokens - a.tokens);

  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const launches = await prismaQuery.launchEvent.groupBy({ by: ['type'], where: { at: { gte: weekAgo } }, _count: true });

  const fmt = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? 'n/a' : x.toFixed(d));
  const pct = (x: number | null | undefined) => (x === null || x === undefined ? 'n/a' : `${Math.round((x - 1) * 100)}%`);
  const ci = (c: [number, number] | null) => (c ? ` (95% CI ${pct(c[0])} to ${pct(c[1])})` : '');
  const j = study.jumpAtBreakEven;
  const e = study.excessOverPlacebo;
  // Lead with whichever break-even-specific measure is significant; say so when its CI spans zero.
  const sig = (c: [number, number] | null) => !!c && c[0] > 1;
  const excessLine =
    e.ratio !== null
      ? `Across ${study.tokens} Solana tokens, crossing a holder's break-even triggers ${pct(e.ratio)} more selling than crossing a fake level 20% lower${ci(e.ci)}${sig(e.ci) ? '' : ', not yet significant'}; ${e.tokensAbove1} of ${study.tokens} tokens point the same way.`
      : 'Not enough break-even touches yet to measure the effect.';
  const jumpLine =
    j.ratio !== null
      ? `The sell rate in the 1% just above break-even is ${pct(j.ratio)} higher than in the 1% just below${ci(j.ci)}${sig(j.ci) ? '' : ', suggestive but not yet conclusive across tokens'}.`
      : null;
  const wt = study.wallTest;
  const r1 = (x: number | null) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);
  const wallLine =
    wt.ratio !== null && wt.wall.resolved > 0
      ? `Do walls stop price? In our backtest, price was rejected at ${r1(wt.wall.rate)} of the walls it reached versus ${r1(wt.thin.rate)} of thin levels on the same days (${fmt(wt.ratio, 2)}x${wt.ci ? `, 95% CI ${fmt(wt.ci[0], 2)} to ${fmt(wt.ci[1], 2)}` : ''})${wt.ci && wt.ci[0] > 1 ? '.' : wt.ci && wt.ci[1] < 1 ? ': walls were broken more often, not less.' : ': no measurable difference, so treat walls as where selling waits, not as a price ceiling.'}`
      : null;
  const bullets = [
    excessLine,
    ...(jumpLine ? [jumpLine] : []),
    ...(wallLine ? [wallLine] : []),
    `Raw comparison: wallets sold ${fmt(study.ratio, 2)}x as often in 4-hour periods that reached their break-even as in periods that stayed within 25% below${study.ci ? ` (95% CI ${fmt(study.ci[0], 2)} to ${fmt(study.ci[1], 2)})` : ''}; part of that is the general pull of being close to even.`,
    nearWalls[0]
      ? `Biggest wall near price: ${nearWalls[0].symbol ?? nearWalls[0].mint.slice(0, 6)}, ${fmt(nearWalls[0].pctFloat)}% of float ${nearWalls[0].distancePct < 0.5 ? 'starting right at the current price' : `waiting ${fmt(nearWalls[0].distancePct)}% above`}.`
      : 'No large walls within 30% of price this week.',
    // Without a week-old snapshot there is nothing to compare, so say nothing rather than "0".
    ...(rows.some((r) => r.prev) ? [`${cleared.length} walls from last week were cleared by price.`] : []),
  ];

  const payload = {
    version: 1,
    week,
    generatedAt: now.toISOString(),
    summary: bullets,
    study,
    nearWalls,
    cleared,
    launchpads,
    launches: Object.fromEntries(launches.map((l) => [l.type, l._count])),
    inputs: rows.map((r) => ({ mint: r.mint, snapshotId: r.snapId, sha256: r.sha256 })),
  };
  const sha256 = sha256Hex(canonicalJson(payload));
  return prismaQuery.report.upsert({
    where: { week },
    create: { week, payload: JSON.parse(canonicalJson(payload)), sha256 },
    update: { payload: JSON.parse(canonicalJson(payload)), sha256, attestation: null, attestTx: null },
  });
}

export async function attestReport(week: string) {
  const r = await prismaQuery.report.findUniqueOrThrow({ where: { week } });
  if (r.attestation) return r;
  const inputs = (r.payload as { inputs?: unknown[] }).inputs ?? [];
  const res = await publishAttestation({
    subject: week,
    kind: 'report',
    method: 'walls-report-v1',
    day: Math.floor(r.createdAt.getTime() / 1000),
    // Reports reuse the snapshot schema; coverage_bps carries the number of tokens covered.
    coverageBps: Math.min(10_000, inputs.length),
    sha256: r.sha256,
  });
  if (!res) return r;
  return prismaQuery.report.update({ where: { week }, data: { attestation: res.attestation, attestTx: res.signature } });
}
