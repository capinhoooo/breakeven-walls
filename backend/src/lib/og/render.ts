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

const fmtPct = (x: number): string => (x >= 10 ? String(Math.round(x)) : x >= 1 ? x.toFixed(1).replace(/\.0$/, '') : x > 0 ? x.toFixed(1) : '0');
const fmtRatio = (r: number): string => (r >= 10 ? String(Math.round(r)) : r.toFixed(1));
const fmtUsd = (v: number): string => (v < 1000 ? String(Math.round(v)) : Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v));

export function fmtPrice(p: number): string {
  if (p >= 1000) return `$${Math.round(p).toLocaleString('en-US')}`;
  if (p >= 1) return `$${p.toFixed(2)}`;
  // Three significant digits for sub-dollar long-tail prices.
  const decimals = Math.min(14, Math.max(2, Math.ceil(-Math.log10(p)) + 2));
  return `$${p.toFixed(decimals)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (d: Date): string => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

const distPhrase = (d: number): string =>
  d < 1 ? 'just above price' : d < 100 ? `${Math.round(d)}% above price` : `at ${(1 + d / 100).toFixed(1)}x today's price`;

// Inter has no emoji or CJK glyphs; drop them rather than render tofu.
const cleanText = (s: string | null, max: number): string => {
  const t = (s ?? '')
    .replace(/[\p{Extended_Pictographic}\p{Cc}\p{Cf}]/gu, '')
    .replace(/[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{P}\p{Zs}\p{S}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}...` : t;
};

interface Claim {
  headline: string;
  detail: string | null;
  note: string | null;
  wall: Wall | null;
}

function buildClaim(d: CardData): Claim {
  const pctUnder = d.float > 0 ? (d.underwater / d.float) * 100 : 0;
  const wall = d.walls.length ? d.walls.reduce((a, b) => (b.distancePct < a.distancePct ? b : a)) : null;

  let wallLine: string | null = null;
  if (wall) {
    const where = distPhrase(wall.distancePct);
    wallLine =
      d.mode === 'full'
        ? `${fmtPct(wall.pctFloat)}% of float is waiting to break even ${where}`
        : `Top wallets holding ${fmtPct(wall.pctFloat)}% of float bought ${where}`;
  }

  // Lead with the wall and the selling it implies; the raw sell-rate ratio overstates break-even (it includes
  // the general "closer to even, sell more" effect), so it is never the headline.
  const pr = d.pressure;
  if (wallLine && wall && pr) {
    const usd = pr.usdByLo.get(wall.lo);
    const base = pr.baseline !== null ? `, vs ${fmtPct(pr.baseline * 100)}% just below` : '';
    return {
      headline: wallLine,
      detail: usd !== undefined && usd >= 1 ? `If price gets there, about $${fmtUsd(usd)} is likely to sell within 4 hours.` : null,
      note: `Holders here sold ${fmtPct(pr.share * 100)}% of their tokens within 4h of breaking even${base}.`,
      wall,
    };
  }

  const s = d.strength;
  const ci = s ? `95% CI ${fmtRatio(s.ci[0])} to ${fmtRatio(s.ci[1])}` : '';
  if (s && s.ci[1] < 1) {
    return {
      headline: 'Holders sold less at break-even, not more',
      detail: wallLine ? `${wallLine}.` : null,
      note: `${fmtRatio(s.ratio)}x the sell rate of periods just underwater, ${ci}.`,
      wall,
    };
  }

  const strengthNote = s ? (s.ci[0] > 1 ? `Holders sold ${fmtRatio(s.ratio)}x as often at break-even as just below (${ci}).` : `No clear break-even selling yet (${fmtRatio(s.ratio)}x, ${ci}).`) : null;
  if (wallLine && wall) {
    const band = `${d.mode === 'full' ? 'Break-even' : 'Average buy price'} ${fmtPrice(wall.lo)} to ${fmtPrice(wall.hi)}.`;
    return { headline: wallLine, detail: band, note: strengthNote, wall };
  }
  if (pctUnder > 0) {
    return { headline: 'No break-even wall above price', detail: `${fmtPct(pctUnder)}% of float is underwater, spread thin across prices.`, note: strengthNote, wall: null };
  }
  return { headline: 'All covered supply is in profit', detail: 'No underwater holders above the current price.', note: strengthNote, wall: null };
}

