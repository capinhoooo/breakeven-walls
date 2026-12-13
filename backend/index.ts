import './dotenv.ts';
import type { FastifyError } from 'fastify';
import { handleServerError } from './src/utils/errorHandler.ts';

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import FastifyCors from '@fastify/cors';
import FastifyRateLimit from '@fastify/rate-limit';
import FastifySwagger from '@fastify/swagger';
import FastifySwaggerUi from '@fastify/swagger-ui';
import { API_TIER, APP_PORT, TRUST_PROXY_HOPS, CORS_ORIGINS, LAUNCH_FEED_ENABLED, READ_ONLY, WORKERS_ENABLED } from './src/config/main-config.ts';

import { tokenRoutes, warmTokenCaches } from './src/routes/tokenRoutes.ts';
import { walletRoutes } from './src/routes/walletRoutes.ts';
import { healthRoutes } from './src/routes/healthRoutes.ts';
import { snapshotRoutes } from './src/routes/snapshotRoutes.ts';
import { ogRoutes } from './src/routes/ogRoutes.ts';
import { launchRoutes } from './src/routes/launchRoutes.ts';
import { reportRoutes } from './src/routes/reportRoutes.ts';
import { actionRoutes, actionsJsonRoute } from './src/routes/actionRoutes.ts';

import { startErrorLogCleanupWorker } from './src/workers/errorLogCleanup.ts';
import { startBackfillWorker } from './src/workers/backfillWorker.ts';
import { startSnapshotWorker } from './src/workers/snapshotWorker.ts';
import { startLaunchFeedWorker, stopLaunchFeedWorker } from './src/workers/launchFeedWorker.ts';
import { startLiveTapeWorker, stopLiveTapeWorker } from './src/workers/liveTapeWorker.ts';
import { liveRoutes } from './src/routes/liveRoutes.ts';
import { prismaQuery } from './src/lib/prisma.ts';
import { startReportWorker } from './src/workers/reportWorker.ts';
import { startAlertWorker } from './src/workers/alertWorker.ts';
import { runInUserLane } from './src/lib/coingecko/client.ts';
import { clientKey } from './src/utils/clientKey.ts';

// X-Forwarded-For is client-controlled unless a known proxy sets it: trust only TRUST_PROXY_HOPS hops (0 = direct).
// requestTimeout bounds slow uploads only (Fastify docs: time to receive the whole request), so SSE streams are unaffected.
const fastify = Fastify({ logger: false, trustProxy: TRUST_PROXY_HOPS > 0 ? TRUST_PROXY_HOPS : false, requestTimeout: 60_000 });

// CoinGecko calls made while serving a request use the visitor lane: fail fast when busy, capped per day.
fastify.addHook('onRequest', (_req, _reply, done) => runInUserLane(done));

await fastify.register(FastifyCors, {
  origin: CORS_ORIGINS.includes('*') ? '*' : CORS_ORIGINS,
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Authorization'],
});

// Default per-IP limit; routes that spend CoinGecko credits set stricter ones.
await fastify.register(FastifyRateLimit, { max: 120, timeWindow: '1 minute', keyGenerator: clientKey });

// OpenAPI spec at /docs/json; must be registered before the routes it documents.
await fastify.register(FastifySwagger, {
  openapi: {
    info: {
      title: 'Break-Even Walls API',
      description:
        'Cost-basis walls, wall strength and attested snapshots for Solana tokens. Market data from the CoinGecko API (on-chain data provided by GeckoTerminal); walls, scores and studies are computed by Break-Even Walls.',
      version: '1.0.0',
    },
  },
});
await fastify.register(FastifySwaggerUi, { routePrefix: '/docs' });

fastify.get('/', async (_request: FastifyRequest, reply: FastifyReply) =>
  reply.status(200).send({ success: true, error: null, data: { name: 'break-even-walls' } })
);

// Unhandled errors never reach clients with internals: 4xx keep Fastify's message, 5xx are logged and generic.
fastify.setErrorHandler((err: FastifyError, _req, reply) => {
  const status = err.statusCode ?? 500;
  if (status < 500) {
    const code = status === 429 ? 'RATE_LIMITED' : (err.code ?? 'BAD_REQUEST');
    return reply.code(status).send({ success: false, error: { code, message: err.message }, data: null, timestamp: new Date().toISOString() });
  }
  return handleServerError(reply, err);
});
fastify.setNotFoundHandler((_req, reply) =>
  reply.code(404).send({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' }, data: null, timestamp: new Date().toISOString() })
);

fastify.register(healthRoutes, { prefix: '/health' });
fastify.register(tokenRoutes, { prefix: '/token' });
fastify.register(walletRoutes, { prefix: '/wallet' });
fastify.register(snapshotRoutes, { prefix: '/snapshot' });
fastify.register(ogRoutes, { prefix: '/og' });
fastify.register(launchRoutes, { prefix: '/launches' });
fastify.register(reportRoutes, { prefix: '/reports' });
fastify.register(actionRoutes, { prefix: '/api/actions' });
fastify.register(liveRoutes, { prefix: '/live' });
fastify.register(actionsJsonRoute);

const start = async (): Promise<void> => {
  try {
    startErrorLogCleanupWorker();
    if (READ_ONLY) console.log(`No paid CoinGecko key (${API_TIER}): read-only mode, stored snapshots and reports plus live public prices and candles`);
    if (WORKERS_ENABLED && !READ_ONLY) {
      startBackfillWorker();
      startSnapshotWorker();
      if (LAUNCH_FEED_ENABLED) startLaunchFeedWorker();
      startLiveTapeWorker().catch((err) => console.error('[LiveTape] start failed:', err));
      startReportWorker();
    }
    // Alerts only need public prices, so they run without a paid key too.
    if (WORKERS_ENABLED) startAlertWorker();
    await fastify.listen({ port: APP_PORT, host: '0.0.0.0' });
    console.log(`Server started on http://localhost:${APP_PORT}`);
    warmTokenCaches().catch((err) => console.warn('[TokenCaches] warmup failed:', err));
  } catch (error) {
    console.log('Error starting server: ', error);
    process.exit(1);
  }
};

// Close the WebSocket and DB pool cleanly on deploy restarts.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    stopLaunchFeedWorker();
    stopLiveTapeWorker();
    await fastify.close().catch(() => undefined);
    await prismaQuery.$disconnect().catch(() => undefined);
    process.exit(0);
  });
}

start();
