import cron from 'node-cron';
import { prismaQuery } from '../lib/prisma.ts';
import { CoinGeckoStream, type CgStreamMessage } from '../lib/coingecko/ws.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';
import { cleanText } from '../utils/miscUtils.ts';
import { CoinGeckoError } from '../lib/coingecko/client.ts';
import { tokenInfo } from '../lib/coingecko/onchain.ts';

// Docs: https://docs.coingecko.com/websocket/onchainnewtoken.md (G4, 0.1 credit per message)

export const LAUNCH_EVENT_TYPES = ['launchpad_new', 'launchpad_graduated', 'dex_new'] as const;
export type LaunchEventType = (typeof LAUNCH_EVENT_TYPES)[number];
const TYPE_SET = new Set<string>(LAUNCH_EVENT_TYPES);

const BATCH_SIZE = 100;
// Bounded so a long DB outage cannot exhaust memory; oldest events are dropped first.
const MAX_BUFFER = 10_000;
const MAX_TEXT = 128;

interface LaunchRow {
  type: LaunchEventType;
  mint: string;
  name: string | null;
  symbol: string | null;
  pool: string | null;
  fromPool: string | null;
  at: Date;
}

let stream: CoinGeckoStream | null = null;
let tasks: cron.ScheduledTask[] = [];
let buffer: LaunchRow[] = [];
let isFlushing = false;
const stats = { received: 0, invalid: 0, inserted: 0, dropped: 0, byType: {} as Record<string, number> };

const text = (v: unknown): string | null => cleanText(v, MAX_TEXT);
const addr = (v: unknown): string | null => (isSolanaAddress(v) ? v : null);

// Third-party payloads are untrusted: validate every field before it reaches the DB.
const parseEvent = (m: CgStreamMessage): LaunchRow | null => {
  if (m.n !== 'solana' || typeof m.ty !== 'string' || !TYPE_SET.has(m.ty)) return null;
  if (!isSolanaAddress(m.ta)) return null;
  if (typeof m.t !== 'number' || !Number.isInteger(m.t) || m.t <= 0) return null;
  return {
    type: m.ty as LaunchEventType,
    mint: m.ta,
    name: text(m.tn),
    symbol: text(m.tsy),
    pool: addr(m.pa),
    fromPool: addr(m.fpa),
    at: new Date(m.t * 1000),
  };
};

const onMessage = (m: CgStreamMessage): void => {
  stats.received++;
  const row = parseEvent(m);
  if (!row) {
    stats.invalid++;
    return;
  }
  stats.byType[row.type] = (stats.byType[row.type] ?? 0) + 1;
  buffer.push(row);
  if (buffer.length > MAX_BUFFER) stats.dropped += buffer.splice(0, buffer.length - MAX_BUFFER).length;
};

const flush = async (): Promise<void> => {
  if (isFlushing || buffer.length === 0) return;
  isFlushing = true;
  try {
    while (buffer.length) {
      const batch = buffer.slice(0, BATCH_SIZE);
      // Unique (type, mint) makes replays after reconnect idempotent.
      const res = await prismaQuery.launchEvent.createMany({ data: batch, skipDuplicates: true });
      buffer.splice(0, batch.length);
      stats.inserted += res.count;
    }
  } catch (error) {
    // Rows stay buffered and are retried on the next tick.
    console.error(`[LaunchFeed] flush failed, ${buffer.length} buffered:`, error);
  } finally {
    isFlushing = false;
  }
};

