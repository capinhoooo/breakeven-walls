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

