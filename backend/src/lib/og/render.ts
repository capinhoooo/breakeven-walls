import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { prismaQuery } from '../prisma.ts';
import { latestSnapshot } from '../walls/snapshot.ts';

export const CARD_W = 1200;
export const CARD_H = 630;

// Midnight emerald, matching the website (web/src/styles.css).
const C = {
  bg: '#071D16',
  panel: '#0E3B2E',
  line: '#174D38',
  text: '#F1FBF6',
  muted: '#9CC2B1',
  dim: '#6E9584',
  red: '#EF7B5F', // coral: underwater supply
  green: '#5EBE97', // mint: in profit
  you: '#FFD27A', // sun: the viewer's own position
  wallBand: 'rgba(239, 123, 95, 0.14)',
};

/** A connected wallet's own basis, drawn as a "you" line. */
export interface CardYou {
  basis: number;
  deeperPct: number | null;
}

export interface CardToken {
  mint: string;
  symbol: string | null;
  name: string | null;
}

interface Bucket {
  lo: number;
  hi: number;
  underwater: number;
  inProfit: number;
}
interface Wall {
  lo: number;
  hi: number;
  pctFloat: number;
  distancePct: number;
}
interface Strength {
  ratio: number;
  ci: [number, number];
}
interface Pressure {
  share: number; // share of held supply sold within 4h of a break-even touch
  baseline: number | null; // same, holders just below break-even
  usdByLo: Map<number, number>;
}
interface CardData {
  mode: 'full' | 'sampled';
  price: number;
  float: number;
  coverage: number;
  underwater: number;
  inProfit: number;
  buckets: Bucket[];
  walls: Wall[];
  strength: Strength | null;
  pressure: Pressure | null;
  asOf: Date | null;
}

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const obj = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Strictly reads a stored snapshot payload; returns null if any field the card shows is missing or malformed. */
function readPayload(payload: unknown): CardData | null {
  const p = obj(payload);
  const d = obj(p?.distribution);
  if (!p || !d) return null;
  const mode = p.mode;
  if (mode !== 'full' && mode !== 'sampled') return null;
  const { price, float, coverage, underwater, inProfit } = d;
  if (!fin(price) || !fin(float) || !fin(coverage) || !fin(underwater) || !fin(inProfit)) return null;
  if (!Array.isArray(d.buckets) || !Array.isArray(d.walls)) return null;

  const buckets: Bucket[] = [];
  for (const raw of d.buckets) {
    const b = obj(raw);
    if (!b || !fin(b.lo) || !fin(b.hi) || !fin(b.underwater) || !fin(b.inProfit) || b.lo <= 0 || b.hi <= b.lo) return null;
    buckets.push({ lo: b.lo, hi: b.hi, underwater: b.underwater, inProfit: b.inProfit });
  }
  const walls: Wall[] = [];
  for (const raw of d.walls) {
    const w = obj(raw);
    if (!w || !fin(w.lo) || !fin(w.hi) || !fin(w.pctFloat) || !fin(w.distancePct)) return null;
    walls.push({ lo: w.lo, hi: w.hi, pctFloat: w.pctFloat, distancePct: w.distancePct });
  }

  // Strength exists only in full mode; anything short of a measured ratio with a CI is not shown.
  let strength: Strength | null = null;
  const s = obj(p.strength);
  if (mode === 'full' && s?.enough === true && fin(s.ratio) && Array.isArray(s.ci) && fin(s.ci[0]) && fin(s.ci[1])) {
    strength = { ratio: s.ratio, ci: [s.ci[0], s.ci[1]] };
  }

  let pressure: Pressure | null = null;
  const sp = obj(p.sellPressure);
  if (mode === 'full' && sp && fin(sp.share) && Array.isArray(sp.walls)) {
    const usdByLo = new Map<number, number>();
    for (const raw of sp.walls) {
      const w = obj(raw);
      if (w && fin(w.lo) && fin(w.usd) && w.usd >= 0) usdByLo.set(w.lo, w.usd);
    }
    pressure = { share: sp.share, baseline: fin(sp.baseline) ? sp.baseline : null, usdByLo };
  }

  const at = typeof p.generatedAt === 'string' ? new Date(p.generatedAt) : null;
  return {
    mode,
    price,
    float,
    coverage,
    underwater,
    inProfit,
    buckets,
    walls,
    strength,
    pressure,
    asOf: at && !Number.isNaN(at.getTime()) ? at : null,
  };
}

