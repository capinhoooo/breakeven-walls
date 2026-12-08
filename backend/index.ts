import './dotenv.ts';
import type { FastifyError } from 'fastify';
import { handleServerError } from './src/utils/errorHandler.ts';

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import FastifyCors from '@fastify/cors';
import FastifyRateLimit from '@fastify/rate-limit';
import FastifySwagger from '@fastify/swagger';
import FastifySwaggerUi from '@fastify/swagger-ui';
import { API_TIER, APP_PORT, TRUST_PROXY_HOPS, CORS_ORIGINS, LAUNCH_FEED_ENABLED, READ_ONLY, WORKERS_ENABLED } from './src/config/main-config.ts';

import { tokenRoutes } from './src/routes/tokenRoutes.ts';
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

