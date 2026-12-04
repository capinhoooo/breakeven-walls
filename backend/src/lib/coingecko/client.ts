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

/** Where a path goes for this server's tier; throws 503 for endpoints that need a paid plan. */
export function routeFor(path: string, query: string, tier = API_TIER, key = COINGECKO_API_KEY): { url: string; headers: Record<string, string> } {
  const qs = query ? `?${query}` : '';
  if (tier === 'pro') return { url: `${COINGECKO_BASE_URL}${path}${qs}`, headers: { 'x-cg-pro-api-key': key } };
  if (!isPublicPath(path)) throw new CoinGeckoError('Read-only mode: this endpoint needs a paid CoinGecko plan', 503, path);
  if (tier === 'demo') return { url: `https://api.coingecko.com/api/v3${path}${qs}`, headers: { 'x-cg-demo-api-key': key } };
  // Keyless: GeckoTerminal's public API takes the same path without /onchain (CoinGecko docs, keyless access).
  return { url: `https://api.geckoterminal.com/api/v2${path.slice('/onchain'.length)}${qs}`, headers: {} };
}

async function fetchRaw(path: string, query: string, maxAttempts = MAX_ATTEMPTS): Promise<{ text: string; status: number }> {
  const { url, headers } = routeFor(path, query);
  if (lane.getStore() === 'user') await chargeUser(path);
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await acquireSlot(path);
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(30_000),
      });
      const text = await res.text();
      if (res.ok) return { text, status: res.status };
      // 408 (upstream timeout, seen on trades/range) and 429 are retryable; other 4xx are not.
      if (!RETRYABLE.has(res.status) && res.status < 500) {
        throw new CoinGeckoError(`CoinGecko ${res.status} on ${path}: ${text.slice(0, 200)}`, res.status, path);
      }
      const retryAfter = Number(res.headers.get('retry-after'));
      lastErr = new CoinGeckoError(`CoinGecko ${res.status} on ${path}`, res.status, path);
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : Math.min(60_000, 2000 * 2 ** attempt);
      if (res.status === 429) coolUntil = Math.max(coolUntil, Date.now() + wait);
      await sleep(wait);
    } catch (err) {
      if (err instanceof CoinGeckoBusy || (err instanceof CoinGeckoError && !RETRYABLE.has(err.status) && err.status < 500)) throw err;
      lastErr = err;
      await sleep(1000 * 2 ** attempt);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`CoinGecko request failed: ${path}`);
}

/**
 * GET a CoinGecko endpoint. ttlSec > 0 uses the Postgres cache; 0 always hits the API.
 * Every response is hashed so snapshots can cite exactly what they were built from.
 */
export async function cgGet<T>(path: string, params: Params = {}, ttlSec = 0, opts: { attempts?: number } = {}): Promise<CgResponse<T>> {
  const query = buildQuery(params);
  const key = `${path}?${query}`;

  if (ttlSec > 0) {
    const hit = await prismaQuery.apiCache.findUnique({ where: { key } });
    if (hit && hit.expiresAt > new Date()) {
      return { body: hit.body as T, sha256: hit.sha256, fetchedAt: hit.fetchedAt, cached: true, path };
    }
  }

  const { text } = await fetchRaw(path, query, opts.attempts);
  const body = JSON.parse(text) as T;
  const sha256 = sha256Hex(text);
  const fetchedAt = new Date();

  if (ttlSec > 0) {
    const expiresAt = new Date(fetchedAt.getTime() + ttlSec * 1000);
    await prismaQuery.apiCache.upsert({
      where: { key },
      create: { key, path, body: body as object, sha256, fetchedAt, expiresAt },
      update: { body: body as object, sha256, fetchedAt, expiresAt },
    });
  }
  return { body, sha256, fetchedAt, cached: false, path };
}

export interface KeyUsage {
  plan: string;
  rate_limit_request_per_minute: number;
  monthly_call_credit: number;
  current_total_monthly_calls: number;
  current_remaining_monthly_calls: number;
  api_key_monthly_call_credit: number;
  api_key_current_total_monthly_calls: number;
}

// Docs: https://docs.coingecko.com/reference/api-usage. account-wide totals; use the api_key_* pair for this key.
export async function getKeyUsage(): Promise<KeyUsage & { api_key_remaining: number }> {
  const { body } = await cgGet<KeyUsage>('/key');
  return { ...body, api_key_remaining: body.api_key_monthly_call_credit - body.api_key_current_total_monthly_calls };
}

export const purgeExpiredCache = async (): Promise<number> => {
  const { count } = await prismaQuery.apiCache.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return count;
};
