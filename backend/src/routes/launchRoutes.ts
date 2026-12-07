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

