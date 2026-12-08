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

