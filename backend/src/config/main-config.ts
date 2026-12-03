// Centralized env config; validated once at startup.
const requiredEnvVars: string[] = ['DATABASE_URL', 'JWT_SECRET'];

for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    console.error(`FATAL: Missing required environment variable: ${envVar}`);
    process.exit(1);
  }
}

const num = (v: string | undefined, fallback: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? n : fallback;
};

// App
export const APP_PORT: number = num(process.env.APP_PORT, 3700);
// Reverse proxies in front of the API (1 on Railway/Fly/Render). 0 means rate limits key on the socket address.
export const TRUST_PROXY_HOPS: number = Math.max(0, Math.floor(num(process.env.TRUST_PROXY_HOPS, 0)));
export const NODE_ENV: string = process.env.NODE_ENV || 'development';
export const IS_DEV: boolean = NODE_ENV === 'development';
export const IS_PROD: boolean = NODE_ENV === 'production';
// Comma-separated list; '*' only for local dev.
export const CORS_ORIGINS: string[] = (process.env.CORS_ORIGINS || 'http://localhost:3200')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Database
export const DATABASE_URL: string = process.env.DATABASE_URL as string;

// Auth
export const JWT_SECRET: string = process.env.JWT_SECRET as string;
// It signs Action state and card links; a short secret could be brute-forced offline from a /sign response.
if (JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET must be at least 32 characters (e.g. openssl rand -hex 32)');
  process.exit(1);
}
// Shared with the web server so its SSR requests are rate-limited per visitor, not as one IP. Empty disables it.
export const SSR_SHARED_SECRET: string = process.env.SSR_SHARED_SECRET || '';
export const JWT_EXPIRES_IN: string = process.env.JWT_EXPIRES_IN || '7d';

// CoinGecko (server-side only, never exposed to the web app)
export const COINGECKO_API_KEY: string = process.env.COINGECKO_API_KEY || '';
// Which CoinGecko access this server has. pro: a paid key (Analyst or above), everything. demo: a free Demo key.
// keyless: no key, GeckoTerminal's public API. demo and keyless reach only the public on-chain basics (pools, pool
// candles, token info, prices), so trade history, holders and streams stay off and snapshots come from the bundle.
// Docs: https://docs.coingecko.com/demo/reference/endpoint-overview, /docs/errors-and-rate-limits
export const COINGECKO_PLAN: 'pro' | 'demo' = process.env.COINGECKO_PLAN === 'demo' ? 'demo' : 'pro';
export const API_TIER: 'pro' | 'demo' | 'keyless' = COINGECKO_API_KEY === '' ? 'keyless' : COINGECKO_PLAN;
// No paid key: serve stored snapshots and reports (judges can run it from a bundle), plus live public data.
export const READ_ONLY: boolean = API_TIER !== 'pro';
export const COINGECKO_BASE_URL: string = process.env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3';
// Backfills pause when this key's remaining monthly credits drop below the floor.
export const CREDIT_FLOOR: number = num(process.env.CREDIT_FLOOR, 50_000);
// Requests are spaced evenly with headroom: Analyst allows 500/min, Demo 100/min (since 2026-05-17), and keyless
// access is limited per IP and shared, so it stays well under.
export const COINGECKO_MAX_RPM: number = num(process.env.COINGECKO_MAX_RPM, API_TIER === 'pro' ? 300 : API_TIER === 'demo' ? 80 : 20);
// Hackathon cap so one token cannot burn the monthly budget.
// CoinGecko calls per UTC day that visitor requests may trigger (quick views, wallet checks, charts). Workers are not counted.
export const USER_DAILY_CALLS: number = num(process.env.USER_DAILY_CALLS, 6_000);
// Hard CoinGecko call budget for one on-demand (non-curated) reconstruction.
export const RECONSTRUCT_MAX_CREDITS: number = num(process.env.RECONSTRUCT_MAX_CREDITS, 3_000);
export const MAX_TRADES_PER_TOKEN: number = num(process.env.MAX_TRADES_PER_TOKEN, 500_000);

