import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { prismaQuery } from '../lib/prisma.ts';
import { getKeyUsage } from '../lib/coingecko/client.ts';
import { API_TIER, CREDIT_FLOOR, LAUNCH_FEED_ENABLED, READ_ONLY, SAS_CLUSTER, WORKERS_ENABLED } from '../config/main-config.ts';

// Public endpoint: cache the /key call and report only ok/low, never the balance.
let usageCache: { at: number; value: Awaited<ReturnType<typeof getKeyUsage>> } | null = null;
const cachedUsage = async () => {
  if (!usageCache || Date.now() - usageCache.at > 60_000) usageCache = { at: Date.now(), value: await getKeyUsage() };
  return usageCache.value;
};

export const healthRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.get('/', async (_req: FastifyRequest, reply: FastifyReply) => {
    const [db, usage] = await Promise.allSettled([prismaQuery.$queryRaw`SELECT 1`, READ_ONLY ? Promise.reject(new Error('read-only')) : cachedUsage()]);
    const queue = db.status === 'fulfilled'
      ? await prismaQuery.token.groupBy({ by: ['backfillState'], _count: true })
      : [];
    const healthy = db.status === 'fulfilled' && (READ_ONLY || usage.status === 'fulfilled');
    return reply.code(healthy ? 200 : 503).send({
      success: healthy,
      error: null,
      data: {
        db: db.status === 'fulfilled',
        mode: READ_ONLY ? 'read-only (recorded data)' : 'live',
        // Where live public data (prices, candles, pools) comes from: paid key, free Demo key, or keyless public API.
        apiTier: API_TIER,
        attestationCluster: SAS_CLUSTER,
        // The graduation stream needs a paid key (OnchainNewToken WebSocket); without one the page shows recorded events.
        launchFeed: WORKERS_ENABLED && LAUNCH_FEED_ENABLED && !READ_ONLY ? 'stream' : 'off',
        coingecko: usage.status === 'fulfilled'
          ? { plan: usage.value.plan, credits: usage.value.api_key_remaining < CREDIT_FLOOR ? 'low' : 'ok' }
          : null,
        backfill: Object.fromEntries(queue.map((q) => [q.backfillState, q._count])),
      },
    });
  });
  done();
};
