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

