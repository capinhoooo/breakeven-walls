import { prismaQuery } from '../prisma.ts';
import { ALERTS_ACTIVE, PUBLIC_WEB_URL } from '../../config/main-config.ts';
import { tokenPrices } from '../coingecko/onchain.ts';
import { latestSnapshot } from '../walls/snapshot.ts';
import { fmtPrice, renderCard, type CardToken } from '../og/render.ts';
import { escapeHtml, sendMessage, sendPhoto } from '../telegram/client.ts';

export const ALERT_MIN_WALL_PCT = 3;
export const APPROACH_PCT = 5;
const DEDUPE_MS = 24 * 3_600_000;
// Walls from an old snapshot no longer describe who is underwater.
const MAX_SNAPSHOT_AGE_MS = 7 * 86_400_000;

export type AlertKind = 'wall_approach' | 'wall_break';

export interface AlertWall {
  lo: number;
  hi: number;
  pctFloat: number;
  wallets: number;
  medianAgeDays: number | null;
}

export interface SnapView {
  walls: AlertWall[];
  /** Expected dollars sold within 4h if price reaches a wall, keyed by the wall's lower edge. */
  pressure: Map<number, number> | null;
}

export interface WallAlert {
  kind: AlertKind;
  wall: AlertWall;
  price: number;
  distancePct: number; // approach: rally needed to reach lo; break: how far price is above hi
  key: string;
}

type Snap = NonNullable<Awaited<ReturnType<typeof latestSnapshot>>>;

const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const rec = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Strict read of an avg-v1 payload; malformed walls are dropped, a malformed payload returns null. */
export function readSnapshot(payload: unknown): SnapView | null {
  const p = rec(payload);
  const d = rec(p?.distribution);
  if (!p || !d || !Array.isArray(d.walls)) return null;
  const walls: AlertWall[] = [];
  for (const raw of d.walls) {
    const w = rec(raw);
    if (!w || !fin(w.lo) || !fin(w.hi) || !fin(w.pctFloat) || !fin(w.wallets) || w.lo <= 0 || w.hi <= w.lo) continue;
    walls.push({ lo: w.lo, hi: w.hi, pctFloat: w.pctFloat, wallets: w.wallets, medianAgeDays: fin(w.medianAgeDays) ? w.medianAgeDays : null });
  }
  const sp = rec(p.sellPressure);
  let pressure: Map<number, number> | null = null;
  if (sp && Array.isArray(sp.walls)) {
    pressure = new Map();
    for (const raw of sp.walls) {
      const w = rec(raw);
      if (w && fin(w.lo) && fin(w.usd) && w.usd >= 0) pressure.set(w.lo, w.usd);
    }
  }
  return { walls, pressure };
}

export const alertKey = (w: AlertWall, snapshotId: string): string => `${w.lo.toPrecision(4)}-${w.hi.toPrecision(4)}:${snapshotId}`;

export const makeAlert = (kind: AlertKind, wall: AlertWall, price: number, snapshotId: string): WallAlert => ({
  kind,
  wall,
  price,
  distancePct: kind === 'wall_approach' ? ((wall.lo - price) / price) * 100 : ((price - wall.hi) / wall.hi) * 100,
  key: alertKey(wall, snapshotId),
});

/** Alerts for a live price, highest priority first: breaks by wall size, then approaches by distance. */
export function findAlerts(view: SnapView, price: number, snapshotId: string): WallAlert[] {
  const walls = view.walls.filter((w) => w.pctFloat >= ALERT_MIN_WALL_PCT);
  const breaks = walls.filter((w) => price > w.hi).sort((a, b) => b.pctFloat - a.pctFloat);
  const approaches = walls
    .filter((w) => price < w.lo && ((w.lo - price) / price) * 100 <= APPROACH_PCT)
    .sort((a, b) => a.lo - b.lo);
  return [...breaks.map((w) => makeAlert('wall_break', w, price, snapshotId)), ...approaches.map((w) => makeAlert('wall_approach', w, price, snapshotId))];
}

const pct = (x: number): string => x.toFixed(1);
const compactUsd = (v: number): string => (v < 1000 ? String(Math.round(v)) : Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const cleanSymbol = (s: string | null): string => (s ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 20);

function wallDetail(w: AlertWall): string {
  const parts = [plural(Math.round(w.wallets), 'wallet', 'wallets')];
  if (w.medianAgeDays !== null) {
    parts.push(w.medianAgeDays < 1 ? 'median under a day old' : `median ${plural(Math.round(w.medianAgeDays), 'day', 'days')} old`);
  }
  return parts.join(', ');
}

/** HTML caption for one alert. All dynamic text is escaped. */
export function alertCaption(token: CardToken, alert: WallAlert, pressure: SnapView['pressure']): string {
  const sym = cleanSymbol(token.symbol);
  const name = sym ? `<b>$${escapeHtml(sym)}</b>` : `<b>${escapeHtml(`${token.mint.slice(0, 4)}...${token.mint.slice(-4)}`)}</b>`;
  const w = alert.wall;
  const band = `${fmtPrice(w.lo)} to ${fmtPrice(w.hi)}`;
  const claim =
    alert.kind === 'wall_approach'
      ? `${name} is ${pct(alert.distancePct)}% below a wall holding ${pct(w.pctFloat)}% of float (${wallDetail(w)}).`
      : `${name} broke through a wall that held ${pct(w.pctFloat)}% of float (${wallDetail(w)}) and now trades ${pct(alert.distancePct)}% above it.`;
  const lines = [claim, `Price ${fmtPrice(alert.price)}, wall ${band}.`];
  const usd = pressure?.get(w.lo);
  if (alert.kind === 'wall_approach' && usd !== undefined && usd >= 1) {
    lines.push(`If it gets there: about $${compactUsd(usd)} of holder supply is likely to sell within 4 hours, based on how this token's holders sold at break-even before.`);
  }
  const href = `${PUBLIC_WEB_URL}/token/${encodeURIComponent(token.mint)}`;
  lines.push('', `<a href="${escapeHtml(href)}">See every wall</a>`, '', 'Walls computed by Break-Even Walls.', 'On-chain data provided by GeckoTerminal');
  return lines.join('\n');
}

