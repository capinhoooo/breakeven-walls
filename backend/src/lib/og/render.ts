import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { prismaQuery } from '../prisma.ts';
import { latestSnapshot } from '../walls/snapshot.ts';
import { livePrices, wallsAbove } from '../walls/livePrice.ts';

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

interface El {
  type: string;
  key: null;
  props: { style?: Record<string, string | number>; children?: (El | string)[] | El | string };
}
type Kid = El | string | null | false | undefined;

const h = (type: string, style: Record<string, string | number>, ...kids: Kid[]): El => {
  const children = kids.filter((k): k is El | string => k !== null && k !== false && k !== undefined);
  return { type, key: null, props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children } };
};

const ROWS = 40;
const CHART_H = 380;
const BAR_W = 330;

function chart(d: CardData, wall: Wall | null, you: CardYou | null): El {
  const g = Math.max(1, Math.ceil(d.buckets.length / ROWS));
  const rows: Bucket[] = [];
  for (let i = 0; i < d.buckets.length; i += g) {
    const part = d.buckets.slice(i, i + g);
    rows.push({
      lo: part[0]!.lo,
      hi: part[part.length - 1]!.hi,
      underwater: part.reduce((s, b) => s + b.underwater, 0),
      inProfit: part.reduce((s, b) => s + b.inProfit, 0),
    });
  }
  rows.reverse();
  const top = Math.log(rows[0]!.hi);
  const bot = Math.log(rows[rows.length - 1]!.lo);
  const yOf = (p: number) => Math.min(CHART_H, Math.max(0, ((top - Math.log(p)) / (top - bot)) * CHART_H));
  const max = Math.max(...rows.map((r) => r.underwater + r.inProfit), Number.MIN_VALUE);
  const rowH = CHART_H / rows.length;
  const hollow = d.mode === 'sampled';

  const seg = (v: number, color: string): El | null => {
    if (v <= 0) return null;
    const w = Math.max(hollow ? 4 : 2, (v / max) * BAR_W);
    return h('div', {
      width: w,
      height: '100%',
      ...(hollow ? { border: `2px solid ${color}`, backgroundColor: 'rgba(0,0,0,0)' } : { backgroundColor: color }),
    });
  };

  const bars = rows.map((r) =>
    h('div', { height: rowH, alignItems: 'center' }, h('div', { height: Math.max(2, rowH - 3), borderRadius: 2, overflow: 'hidden' }, seg(r.inProfit, C.green), seg(r.underwater, C.red)))
  );

  const priceY = yOf(d.price);
  const labels: { y: number; text: string; color: string; bold: boolean }[] = [];
  labels.push({ y: priceY, text: `${fmtPrice(d.price)} now`, color: C.text, bold: true });
  let band: El | null = null;
  if (wall) {
    const y1 = yOf(wall.hi);
    const y2 = yOf(wall.lo);
    band = h('div', { position: 'absolute', left: 0, top: y1, width: BAR_W + 10, height: Math.max(4, y2 - y1), backgroundColor: C.wallBand, borderTop: `1px dashed ${C.red}` });
    let wy = (y1 + y2) / 2;
    if (Math.abs(wy - priceY) < 26) wy = priceY - 26;
    labels.push({ y: wy, text: `Wall ${fmtPct(wall.pctFloat)}%`, color: C.red, bold: true });
  }
  let youLine: El | null = null;
  if (you) {
    const yy = yOf(you.basis);
    youLine = h('div', { position: 'absolute', left: 0, top: yy - 1.5, width: BAR_W + 10, height: 3, backgroundColor: C.you });
    let ly = yy;
    while (labels.some((l) => Math.abs(l.y - ly) < 24)) ly += ly < CHART_H / 2 ? 24 : -24;
    labels.push({ y: ly, text: `You ${fmtPrice(you.basis)}`, color: C.you, bold: true });
  }
  for (const [y, p] of [[0, rows[0]!.hi], [CHART_H, rows[rows.length - 1]!.lo]] as const) {
    if (labels.every((l) => Math.abs(l.y - y) > 24)) labels.push({ y, text: fmtPrice(p), color: C.dim, bold: false });
  }

  return h(
    'div',
    { position: 'relative', width: BAR_W + 150, height: CHART_H },
    band,
    h('div', { flexDirection: 'column', width: BAR_W, height: CHART_H }, ...bars),
    h('div', { position: 'absolute', left: 0, top: priceY - 1, width: BAR_W + 10, height: 2, backgroundColor: C.text, opacity: 0.85 }),
    youLine,
    ...labels.map((l) =>
      h('div', { position: 'absolute', left: BAR_W + 18, top: Math.min(CHART_H - 12, Math.max(-12, l.y - 12)), height: 24, alignItems: 'center', fontSize: 19, fontWeight: l.bold ? 600 : 400, color: l.color }, l.text)
    )
  );
}

const footer = (asOf: Date | null): El =>
  h(
    'div',
    { justifyContent: 'space-between', alignItems: 'flex-end', borderTop: `1px solid ${C.line}`, paddingTop: 18, fontSize: 18, color: C.muted },
    h('div', { flexDirection: 'column', gap: 4 }, h('div', {}, 'On-chain data provided by GeckoTerminal'), h('div', {}, 'Walls and scores computed by Break-Even Walls')),
    asOf ? h('div', {}, `Snapshot ${fmtDate(asOf)}`) : null
  );

const header = (token: CardToken): El => {
  const symbol = cleanText(token.symbol, 14);
  const name = cleanText(token.name, 34);
  const title = symbol || name || `${token.mint.slice(0, 4)}...${token.mint.slice(-4)}`;
  return h(
    'div',
    { justifyContent: 'space-between', alignItems: 'center' },
    h('div', { alignItems: 'baseline', gap: 16 }, h('div', { fontSize: 40, fontWeight: 700, color: C.text }, symbol ? `$${title}` : title), name && symbol ? h('div', { fontSize: 26, color: C.muted }, name) : null),
    h('div', { fontSize: 18, fontWeight: 600, letterSpacing: 3, color: C.dim }, 'BREAK-EVEN WALLS')
  );
};

const frame = (...kids: Kid[]): El =>
  h('div', { width: CARD_W, height: CARD_H, flexDirection: 'column', backgroundColor: C.bg, padding: '44px 56px 36px', fontFamily: 'Inter', color: C.text }, ...kids);

function neutralTree(token: CardToken, message: string): El {
  return frame(
    header(token),
    h('div', { flexGrow: 1, flexDirection: 'column', justifyContent: 'center' }, h('div', { fontSize: 56, fontWeight: 700, color: C.muted }, message)),
    footer(null)
  );
}

const chip = (color: string | null, label: string, value: string): El =>
  h(
    'div',
    { alignItems: 'center', gap: 10, fontSize: 22, color: C.muted },
    color ? h('div', { width: 12, height: 12, borderRadius: 6, backgroundColor: color }) : null,
    label,
    h('div', { color: C.text, fontWeight: 600 }, value)
  );

function dataTree(token: CardToken, d: CardData, you: CardYou | null): El {
  const claim = you ? youClaim(d, you, buildClaim(d)) : buildClaim(d);
  const pct = (v: number) => `${fmtPct(d.float > 0 ? (v / d.float) * 100 : 0)}%`;
  const cov = `${fmtPct(d.coverage * 100)}% of float`;
  const coverage = d.mode === 'full' ? `Full reconstruction, covers ${cov}` : `Top-wallet sample, covers ${cov}`;
  const marker = h('div', {
    width: 16,
    height: 16,
    borderRadius: 3,
    ...(d.mode === 'full' ? { backgroundColor: C.muted } : { border: `2px solid ${C.muted}` }),
  });

  return frame(
    header(token),
    h(
      'div',
      { flexGrow: 1, justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, paddingBottom: 20 },
      h(
        'div',
        { flexDirection: 'column', width: 600, height: CHART_H + 30, justifyContent: 'space-between' },
        h(
          'div',
          { flexDirection: 'column', gap: 18 },
          h('div', { fontSize: 52, fontWeight: 700, lineHeight: 1.12, letterSpacing: -1, color: C.text }, claim.headline),
          claim.detail ? h('div', { fontSize: 23, lineHeight: 1.35, color: C.muted }, claim.detail) : null,
          claim.note ? h('div', { fontSize: 19, lineHeight: 1.35, color: C.dim }, claim.note) : null
        ),
        h(
          'div',
          { flexDirection: 'column', gap: 16 },
          h('div', { gap: 28 }, chip(C.red, 'Underwater', pct(d.underwater)), chip(C.green, 'In profit', pct(d.inProfit))),
          h('div', { alignItems: 'center', gap: 12, fontSize: 22, fontWeight: 600, color: C.text }, marker, coverage)
        )
      ),
      h(
        'div',
        { flexDirection: 'column', gap: 12 },
        h('div', { fontSize: 18, color: C.dim }, d.mode === 'full' ? 'Supply by cost basis' : 'Top-wallet supply by average buy price'),
        chart(d, claim.wall, you)
      )
    ),
    footer(d.asOf)
  );
}

// Bundled serverless builds move this file, so fall back to paths relative to the deploy root.
const readFirst = async (paths: string[]): Promise<Buffer> => {
  for (const p of paths) {
    try {
      return await readFile(p);
    } catch {
      // try the next candidate
    }
  }
  throw new Error(`Asset not found: ${paths[0]}`);
};
const roots = () => [process.cwd(), join(process.cwd(), 'backend'), ...(process.env.LAMBDA_TASK_ROOT ? [process.env.LAMBDA_TASK_ROOT, join(process.env.LAMBDA_TASK_ROOT, 'backend')] : [])];
const assetPaths = (rel: string) => {
  let local: string[] = [];
  try {
    local = [fileURLToPath(new URL(`../../../${rel}`, import.meta.url))];
  } catch {
    // no module URL inside some bundles
  }
  return [...local, ...roots().map((r) => join(r, rel))];
};

let fontsP: Promise<{ name: string; data: Buffer; weight: 400 | 600 | 700; style: 'normal' }[]> | null = null;
const loadFonts = () =>
  (fontsP ??= Promise.all(
    ([['Inter-Regular.ttf', 400], ['Inter-SemiBold.ttf', 600], ['Inter-Bold.ttf', 700]] as const).map(async ([file, weight]) => ({
      name: 'Inter',
      data: await readFirst(assetPaths(`assets/fonts/${file}`)),
      weight,
      style: 'normal' as const,
    }))
  ).catch((e) => {
    fontsP = null;
    throw e;
  }));

const wasmPaths = () => {
  const out: string[] = [];
  try {
    out.push(fileURLToPath(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  } catch {
    // resolution can fail inside a bundle; the deploy-root paths below cover it
  }
  return [...out, ...roots().map((r) => join(r, 'node_modules/@resvg/resvg-wasm/index_bg.wasm'))];
};

let wasmP: Promise<void> | null = null;
const ensureWasm = () =>
  (wasmP ??= readFirst(wasmPaths())
    .then((buf) => initWasm(buf))
    .catch((e) => {
      wasmP = null;
      throw e;
    }));

async function toPng(tree: El): Promise<Buffer> {
  const [fonts] = await Promise.all([loadFonts(), ensureWasm()]);
  const svg = await satori(tree, { width: CARD_W, height: CARD_H, fonts });
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: CARD_W } });
  const img = resvg.render();
  try {
    return Buffer.from(img.asPng());
  } finally {
    img.free();
    resvg.free();
  }
}

/** Renders a 1200x630 PNG card from a stored snapshot payload. Pure: no DB access. */
function youClaim(d: CardData, you: CardYou, base: Claim): Claim {
  const diff = (you.basis / d.price - 1) * 100;
  const headline =
    Math.abs(diff) < 1 ? 'You are at break-even' : diff > 0 ? `You are ${fmtPct(diff)}% underwater` : `You are ${fmtPct(-diff / (1 + diff / 100))}% in profit`;
  const detail = `Your break-even is ${fmtPrice(you.basis)}.${you.deeperPct !== null ? ` ${fmtPct(you.deeperPct)}% of covered supply sits above yours.` : ''}`;
  return { headline, detail, note: base.headline, wall: base.wall };
}

export function renderCard(payload: unknown, token: CardToken, you: CardYou | null = null): Promise<Buffer> {
  if (payload === null || payload === undefined) return toPng(neutralTree(token, 'No walls computed yet'));
  const d = readPayload(payload);
  if (!d) {
    console.warn(JSON.stringify({ level: 'warn', msg: 'og: malformed snapshot payload', mint: token.mint }));
    return toPng(neutralTree(token, 'No walls computed yet'));
  }
  if (!d.buckets.length || !(d.price > 0)) return toPng(neutralTree(token, 'No cost-basis data yet'));
  return toPng(dataTree(token, d, you && you.basis > 0 && Number.isFinite(you.basis) ? you : null));
}

/** Loads token and latest snapshot, with walls re-measured from the live price so the card matches the page. Null for unknown mints. */
export async function loadCardInput(mint: string) {
  const [token, snap, live] = await Promise.all([
    prismaQuery.token.findUnique({ where: { mint }, select: { mint: true, symbol: true, name: true } }),
    latestSnapshot(mint),
    livePrices([mint]),
  ]);
  if (!token) return null;
  const price = live.get(mint)?.price ?? null;
  const p = snap?.payload as { distribution?: { price?: number; walls?: { lo: number; hi: number }[] } } | null | undefined;
  const payload =
    price && p?.distribution?.walls ? { ...p, distribution: { ...p.distribution, price, walls: wallsAbove(p.distribution.walls, price) } } : (snap?.payload ?? null);
  // Part of the cache key: 3 significant digits, so the card re-renders when the price really moves.
  const priceKey = price ? price.toPrecision(3) : 'snap';
  return { token, snap, payload, priceKey };
}

/** Renders the share card for a mint from its latest snapshot. Returns null for unknown mints. */
export async function renderTokenCard(mint: string): Promise<Buffer | null> {
  const input = await loadCardInput(mint);
  if (!input) return null;
  return renderCard(input.payload, input.token);
}
