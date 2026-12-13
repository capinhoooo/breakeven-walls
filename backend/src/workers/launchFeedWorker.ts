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

// One token-info call per graduation (~1 credit each) for the logo and is_nsfw. Only recent events, a few per tick,
// so a backlog after downtime can't burst. Docs: https://docs.coingecko.com/reference/token-info-contract-address.md
const ENRICH_PER_TICK = 4;
const ENRICH_WINDOW_MS = 2 * 3600_000;
let isEnriching = false;
const safeImage = (u: unknown): string | null => (typeof u === 'string' && /^https:\/\/[^\s"'<>]{1,500}$/.test(u) ? u : null);

const enrich = async (): Promise<void> => {
  if (isEnriching) return;
  isEnriching = true;
  try {
    const rows = await prismaQuery.launchEvent.findMany({
      where: { checkedAt: null, at: { gte: new Date(Date.now() - ENRICH_WINDOW_MS) } },
      orderBy: { at: 'desc' },
      take: ENRICH_PER_TICK,
      select: { id: true, mint: true, at: true },
    });
    for (const r of rows) {
      try {
        const a = (await tokenInfo(r.mint)).body.data.attributes;
        await prismaQuery.launchEvent.update({
          where: { id: r.id },
          data: { imageUrl: safeImage(a.image_url), nsfw: a.is_nsfw === true, checkedAt: new Date() },
        });
      } catch (err) {
        // Not indexed yet, or rate limited: retry for 10 minutes. After that, or on other errors, mark checked without data (stays hidden).
        const retry = err instanceof CoinGeckoError && [404, 429, 503].includes(err.status);
        if (retry && Date.now() - r.at.getTime() < 10 * 60_000) continue;
        await prismaQuery.launchEvent.update({ where: { id: r.id }, data: { checkedAt: new Date() } });
      }
    }
  } catch (error) {
    console.error('[LaunchFeed] enrich failed:', error);
  } finally {
    isEnriching = false;
  }
};

const logSummary = (): void => {
  const types = LAUNCH_EVENT_TYPES.map((t) => `${t}=${stats.byType[t] ?? 0}`).join(' ');
  console.log(
    `[LaunchFeed] 1m: ${types} received=${stats.received} invalid=${stats.invalid} inserted=${stats.inserted} dropped=${stats.dropped} buffered=${buffer.length}`
  );
  stats.received = stats.invalid = stats.inserted = stats.dropped = 0;
  stats.byType = {};
};

export const startLaunchFeedWorker = (): void => {
  if (stream) return;
  stream = new CoinGeckoStream({
    channel: 'OnchainNewToken',
    label: 'LaunchFeed',
    filter: { network_ids: ['solana'], event_types: ['launchpad_graduated'] },
    onMessage,
  });
  stream.start();
  tasks = [cron.schedule('*/5 * * * * *', flush), cron.schedule('*/15 * * * * *', enrich), cron.schedule('* * * * *', logSummary)];
  console.log('[LaunchFeed] Worker started: OnchainNewToken solana, flush every 5 s');
};

/** Closes the stream and flushes what is buffered. */
export const stopLaunchFeedWorker = async (): Promise<void> => {
  tasks.forEach((t) => t.stop());
  tasks = [];
  await stream?.stop();
  stream = null;
  await flush();
};
