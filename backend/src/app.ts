// The Fastify app with every route registered, shared by the long-running server (index.ts) and the Netlify function.
import '../dotenv.ts';
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify';
import FastifyCors from '@fastify/cors';
import FastifyRateLimit from '@fastify/rate-limit';
import FastifySwagger from '@fastify/swagger';
import FastifySwaggerUi from '@fastify/swagger-ui';
import { handleServerError } from './utils/errorHandler.ts';
import { TRUST_PROXY_HOPS, CORS_ORIGINS } from './config/main-config.ts';
import { tokenRoutes } from './routes/tokenRoutes.ts';
import { walletRoutes } from './routes/walletRoutes.ts';
import { healthRoutes } from './routes/healthRoutes.ts';
import { snapshotRoutes } from './routes/snapshotRoutes.ts';
import { ogRoutes } from './routes/ogRoutes.ts';
import { launchRoutes } from './routes/launchRoutes.ts';
import { reportRoutes } from './routes/reportRoutes.ts';
import { actionRoutes, actionsJsonRoute } from './routes/actionRoutes.ts';
import { liveRoutes } from './routes/liveRoutes.ts';
import { runInUserLane } from './lib/coingecko/client.ts';
import { clientKey } from './utils/clientKey.ts';

// X-Forwarded-For is client-controlled unless a known proxy sets it: trust only TRUST_PROXY_HOPS hops (0 = direct).
// requestTimeout bounds slow uploads only (Fastify docs: time to receive the whole request), so SSE streams are unaffected.
export const app = Fastify({ logger: false, trustProxy: TRUST_PROXY_HOPS > 0 ? TRUST_PROXY_HOPS : false, requestTimeout: 60_000 });

// CoinGecko calls made while serving a request use the visitor lane: fail fast when busy, capped per day.
app.addHook('onRequest', (_req, _reply, done) => runInUserLane(done));

await app.register(FastifyCors, {
  origin: CORS_ORIGINS.includes('*') ? '*' : CORS_ORIGINS,
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Authorization'],
});

// Default per-IP limit; routes that spend CoinGecko credits set stricter ones.
await app.register(FastifyRateLimit, { max: 120, timeWindow: '1 minute', keyGenerator: clientKey });

// OpenAPI spec at /docs/json; must be registered before the routes it documents.
await app.register(FastifySwagger, {
  openapi: {
    info: {
      title: 'Break-Even Walls API',
      description:
        'Cost-basis walls, wall strength and attested snapshots for Solana tokens. Market data from the CoinGecko API (on-chain data provided by GeckoTerminal); walls, scores and studies are computed by Break-Even Walls.',
      version: '1.0.0',
    },
  },
});
await app.register(FastifySwaggerUi, { routePrefix: '/docs' });

app.get('/', async (_request: FastifyRequest, reply: FastifyReply) =>
  reply.status(200).send({ success: true, error: null, data: { name: 'break-even-walls' } })
);

// Unhandled errors never reach clients with internals: 4xx keep Fastify's message, 5xx are logged and generic.
app.setErrorHandler((err: FastifyError, _req, reply) => {
  const status = err.statusCode ?? 500;
  if (status < 500) {
    const code = status === 429 ? 'RATE_LIMITED' : (err.code ?? 'BAD_REQUEST');
    return reply.code(status).send({ success: false, error: { code, message: err.message }, data: null, timestamp: new Date().toISOString() });
  }
  return handleServerError(reply, err);
});
app.setNotFoundHandler((_req, reply) =>
  reply.code(404).send({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' }, data: null, timestamp: new Date().toISOString() })
);

app.register(healthRoutes, { prefix: '/health' });
app.register(tokenRoutes, { prefix: '/token' });
app.register(walletRoutes, { prefix: '/wallet' });
app.register(snapshotRoutes, { prefix: '/snapshot' });
app.register(ogRoutes, { prefix: '/og' });
app.register(launchRoutes, { prefix: '/launches' });
app.register(reportRoutes, { prefix: '/reports' });
app.register(actionRoutes, { prefix: '/api/actions' });
app.register(liveRoutes, { prefix: '/live' });
app.register(actionsJsonRoute);
