import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { prismaQuery } from '../lib/prisma.ts';
import { handleError } from '../utils/errorHandler.ts';
import { READ_ONLY } from '../config/main-config.ts';
import { LAUNCH_EVENT_TYPES, type LaunchEventType } from '../workers/launchFeedWorker.ts';

type RecentQuery = { Querystring: { type?: string; limit?: string } };
type StatsQuery = { Querystring: { days?: string } };

const DAY_MS = 86_400_000;
const MAX_DAYS = 90;

// Strict integer parse: rejects "1e2", "5abc", negatives and out-of-range values.
const parseIntInRange = (raw: string | undefined, fallback: number, min: number, max: number): number | null => {
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d{1,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
};

const isLaunchType = (v: string): v is LaunchEventType => (LAUNCH_EVENT_TYPES as readonly string[]).includes(v);

export const launchRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.get('/recent', async (req: FastifyRequest<RecentQuery>, reply: FastifyReply) => {
    const { type } = req.query;
    if (type !== undefined && !isLaunchType(type)) {
      return handleError(reply, 400, `type must be one of ${LAUNCH_EVENT_TYPES.join(', ')}`, 'INVALID_TYPE');
    }
    const limit = parseIntInRange(req.query.limit, 50, 1, 200);
    if (limit === null) return handleError(reply, 400, 'limit must be an integer between 1 and 200', 'INVALID_LIMIT');

    try {
      const events = await prismaQuery.launchEvent.findMany({
        // CoinGecko flags NSFW names (is_nsfw); live mode also waits for the check. Prisma's `not: true` would drop NULLs, hence OR.
        where: {
          ...(type ? { type } : {}),
          OR: [{ nsfw: false }, ...(READ_ONLY ? [{ nsfw: null }] : [])],
        },
        orderBy: { at: 'desc' },
        take: limit,
        select: { type: true, mint: true, name: true, symbol: true, pool: true, fromPool: true, imageUrl: true, at: true },
      });
      return reply.code(200).send({ success: true, error: null, data: events });
    } catch (err) {
      return handleError(reply, 500, 'Failed to load launches', 'LAUNCHES_FAILED', err as Error);
    }
  });

  app.get('/stats', async (req: FastifyRequest<StatsQuery>, reply: FastifyReply) => {
    const days = parseIntInRange(req.query.days, 7, 1, MAX_DAYS);
    if (days === null) return handleError(reply, 400, `days must be an integer between 1 and ${MAX_DAYS}`, 'INVALID_DAYS');

    const todayUtc = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z').getTime();
    const since = new Date(todayUtc - (days - 1) * DAY_MS);

    try {
      // "at" is timestamp(3) stored in UTC, so date_trunc yields UTC days.
      const rows = await prismaQuery.$queryRaw<{ day: string; type: string; count: number }[]>`
        SELECT to_char(date_trunc('day', "at"), 'YYYY-MM-DD') AS day, "type", COUNT(*)::int AS count
        FROM "LaunchEvent"
        WHERE "at" >= ${since}
        GROUP BY 1, 2
        ORDER BY 1`;

      const zero = (): Record<LaunchEventType, number> => ({ launchpad_new: 0, launchpad_graduated: 0, dex_new: 0 });
      const byDay = new Map<string, Record<LaunchEventType, number>>();
      for (let i = 0; i < days; i++) byDay.set(new Date(since.getTime() + i * DAY_MS).toISOString().slice(0, 10), zero());
      for (const r of rows) {
        const bucket = byDay.get(r.day);
        if (bucket && isLaunchType(r.type)) bucket[r.type] = r.count;
      }

      const data = [...byDay].map(([day, counts]) => ({ day, ...counts }));
      return reply.code(200).send({ success: true, error: null, data: { days, since: since.toISOString(), series: data } });
    } catch (err) {
      return handleError(reply, 500, 'Failed to load launch stats', 'LAUNCH_STATS_FAILED', err as Error);
    }
  });

  done();
};
