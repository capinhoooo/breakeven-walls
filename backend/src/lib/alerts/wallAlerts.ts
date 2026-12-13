import { prismaQuery } from '../prisma.ts';
import { ALERTS_ACTIVE, PUBLIC_WEB_URL, READ_ONLY } from '../../config/main-config.ts';
import { tokenPrices } from '../coingecko/onchain.ts';
import { latestSnapshot } from '../walls/snapshot.ts';
import { fmtPrice, renderCard, type CardToken } from '../og/render.ts';
import { escapeHtml, sendMessage, sendPhoto } from '../telegram/client.ts';

export const ALERT_MIN_WALL_PCT = 3;
export const APPROACH_PCT = 5;
const DEDUPE_MS = 24 * 3_600_000;
// Walls from an old snapshot no longer describe who is underwater.
// Without a paid key snapshots stop refreshing; alerts keep running on them and the caption dates the walls.
const MAX_SNAPSHOT_AGE_MS = (READ_ONLY ? 30 : 7) * 86_400_000;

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
export function alertCaption(token: CardToken, alert: WallAlert, pressure: SnapView['pressure'], asOf?: Date): string {
  const sym = cleanSymbol(token.symbol);
  const name = sym ? `<b>$${escapeHtml(sym)}</b>` : `<b>${escapeHtml(`${token.mint.slice(0, 4)}...${token.mint.slice(-4)}`)}</b>`;
  const w = alert.wall;
  const band = `${fmtPrice(w.lo)} to ${fmtPrice(w.hi)}`;
  const claim =
    alert.kind === 'wall_approach'
      ? `${name} is ${pct(alert.distancePct)}% below a wall holding ${pct(w.pctFloat)}% of float (${wallDetail(w)}).`
      : `${name} broke through a wall that held ${pct(w.pctFloat)}% of float (${wallDetail(w)}) and now trades ${pct(alert.distancePct)}% above it.`;
  const lines = [claim, `Price ${fmtPrice(alert.price)}, wall ${band}.`];
  if (asOf) lines.push(`Walls as of ${asOf.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}, price live.`);
  const usd = pressure?.get(w.lo);
  if (alert.kind === 'wall_approach' && usd !== undefined && usd >= 1) {
    lines.push(`If it gets there: about $${compactUsd(usd)} of holder supply is likely to sell within 4 hours, based on how this token's holders sold at break-even before.`);
  }
  const href = `${PUBLIC_WEB_URL}/token/${encodeURIComponent(token.mint)}`;
  lines.push('', `<a href="${escapeHtml(href)}">See every wall</a>`, '', 'Walls computed by Break-Even Walls.', 'On-chain data provided by GeckoTerminal');
  return lines.join('\n');
}

/** Claims the dedupe slot, sends card + caption, records the message id. Returns null when deduped. */
export async function deliverAlert(token: CardToken, snap: Snap, alert: WallAlert, pressure: SnapView['pressure']): Promise<number | null> {
  const where = { mint: token.mint, kind: alert.kind, key: alert.key };
  const dup = await prismaQuery.alertLog.findFirst({ where: { ...where, createdAt: { gte: new Date(Date.now() - DEDUPE_MS) } }, select: { id: true } });
  if (dup) return null;

  const caption = alertCaption(token, alert, pressure, snap.day);
  // Claim before sending so a crash after delivery cannot cause a repost.
  const claim = await prismaQuery.alertLog.create({
    data: { ...where, channel: 'telegram', payload: { price: alert.price, distancePct: alert.distancePct, wall: { ...alert.wall }, snapshotId: snap.id } },
  });
  try {
    const png = await renderCard(snap.payload, token).catch((err) => {
      console.error(JSON.stringify({ level: 'error', msg: 'alerts: card render failed, sending text only', mint: token.mint, err: String(err) }));
      return null;
    });
    const messageId = png ? await sendPhoto(png, caption) : await sendMessage(caption);
    await prismaQuery.alertLog.update({ where: { id: claim.id }, data: { messageId: String(messageId) } });
    return messageId;
  } catch (err) {
    // Release the claim so the next run retries.
    await prismaQuery.alertLog.delete({ where: { id: claim.id } }).catch(() => undefined);
    throw err;
  }
}

/** One pass over curated tokens: at most one alert per token per run. */
export async function checkWallAlerts(): Promise<{ tokens: number; priced: number; sent: number; failed: number }> {
  if (!ALERTS_ACTIVE) return { tokens: 0, priced: 0, sent: 0, failed: 0 };
  const tokens = await prismaQuery.token.findMany({ where: { curated: true }, select: { mint: true, symbol: true, name: true } });

  const cutoff = Date.now() - MAX_SNAPSHOT_AGE_MS;
  const ready: { token: CardToken; snap: Snap; view: SnapView }[] = [];
  for (const token of tokens) {
    const snap = await latestSnapshot(token.mint, 'avg-v1');
    if (!snap || snap.day.getTime() < cutoff) continue;
    const view = readSnapshot(snap.payload);
    if (view?.walls.some((w) => w.pctFloat >= ALERT_MIN_WALL_PCT)) ready.push({ token, snap, view });
  }
  if (!ready.length) return { tokens: tokens.length, priced: 0, sent: 0, failed: 0 };

  const prices = await tokenPrices(ready.map((r) => r.token.mint));
  let sent = 0;
  let failed = 0;
  for (const { token, snap, view } of ready) {
    const price = prices.get(token.mint);
    if (price === undefined) continue;
    for (const alert of findAlerts(view, price, snap.id)) {
      try {
        const id = await deliverAlert(token, snap, alert, view.pressure);
        if (id === null) continue;
        sent++;
        console.log(JSON.stringify({ level: 'info', msg: 'alerts: sent', mint: token.mint, kind: alert.kind, key: alert.key, messageId: id }));
      } catch (err) {
        failed++;
        console.error(JSON.stringify({ level: 'error', msg: 'alerts: delivery failed', mint: token.mint, kind: alert.kind, err: String(err) }));
      }
      break;
    }
  }
  return { tokens: tokens.length, priced: prices.size, sent, failed };
}
