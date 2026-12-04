import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { prismaQuery } from '../prisma.ts';
import { API_TIER, COINGECKO_API_KEY, COINGECKO_BASE_URL, COINGECKO_MAX_RPM, CREDIT_FLOOR, USER_DAILY_CALLS } from '../../config/main-config.ts';
import { sleep } from '../../utils/miscUtils.ts';

// Docs: https://docs.coingecko.com/reference/authentication (header x-cg-pro-api-key, 1 credit per 200 response)

export type Params = Record<string, string | number | boolean | undefined | null>;

export interface CgResponse<T> {
  body: T;
  sha256: string;
  fetchedAt: Date;
  cached: boolean;
  path: string;
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    public status: number,
    public path: string
  ) {
    super(message);
  }
}

const sha256Hex = (s: string): string => createHash('sha256').update(s).digest('hex');

const buildQuery = (params: Params): string => {
  const entries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [k, String(v)] as [string, string])
    .sort(([a], [b]) => a.localeCompare(b));
  return new URLSearchParams(entries).toString();
};

/** Thrown on visitor requests when the shared queue is backed up or the visitor budget is spent. */
export class CoinGeckoBusy extends CoinGeckoError {
  constructor(path: string) {
    super('CoinGecko queue busy', 503, path);
  }
}

// Requests made while serving an HTTP request run in the user lane (set in an onRequest hook).
// They fail fast instead of queueing behind workers, and draw from a daily budget, so anonymous traffic can't drain credits.
const lane = new AsyncLocalStorage<'user'>();
export const runInUserLane = (fn: () => void): void => lane.run('user', fn);
const USER_MAX_WAIT_MS = 10_000;
let userDay = '';
let userCalls = 0;
let usageCheckedAt = 0;
let belowFloor = false;

const chargeUser = async (path: string): Promise<void> => {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== userDay) (userDay = day), (userCalls = 0);
  if (++userCalls > USER_DAILY_CALLS) throw new CoinGeckoBusy(path);
  // Only paid keys have a /key usage endpoint and a credit balance to protect.
  if (API_TIER === 'pro' && Date.now() - usageCheckedAt > 60_000) {
    usageCheckedAt = Date.now();
    // The /key check itself runs outside the user lane so it never recurses here.
    belowFloor = await lane.exit(() => getKeyUsage()).then((u) => u.api_key_remaining < CREDIT_FLOOR, () => belowFloor);
  }
  if (belowFloor) throw new CoinGeckoBusy(path);
};

// Evenly spaced requests: bursts inside the minute were rejected with 429 at 400 req/min (2026-12-08).
// A 429 also pushes every caller back for a cool-down.
let nextSlot = 0;
let coolUntil = 0;
const acquireSlot = async (path: string): Promise<void> => {
  const gap = 60_000 / COINGECKO_MAX_RPM;
  const now = Date.now();
  const at = Math.max(now, nextSlot, coolUntil);
  if (lane.getStore() === 'user' && at - now > USER_MAX_WAIT_MS) throw new CoinGeckoBusy(path);
  nextSlot = at + gap;
  if (at > now) await sleep(at - now);
};

const MAX_ATTEMPTS = 6;
const RETRYABLE = new Set([408, 429]);

// Public on-chain basics that the free Demo plan and keyless access both serve (demo endpoint overview).
const PUBLIC_PATHS = [
  /^\/onchain\/networks\/solana\/tokens\/[^/]+\/pools$/,
  /^\/onchain\/networks\/solana\/pools\/[^/]+\/ohlcv\/(day|hour|minute)$/,
  /^\/onchain\/networks\/solana\/tokens\/[^/]+\/info$/,
  /^\/onchain\/networks\/solana\/tokens\/[^/]+$/,
  /^\/onchain\/simple\/networks\/solana\/token_price\/[^/]+$/,
];
export const isPublicPath = (path: string): boolean => PUBLIC_PATHS.some((re) => re.test(path));

