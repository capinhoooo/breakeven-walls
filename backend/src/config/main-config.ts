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

// Solana mainnet reads (token accounts, mint info). Data always comes from mainnet.
export const SOLANA_RPC_URL: string = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
// Attestations are written to this cluster (devnet for the hackathon demo).
export const SAS_CLUSTER: 'devnet' | 'mainnet' = process.env.SAS_CLUSTER === 'mainnet' ? 'mainnet' : 'devnet';
export const SAS_RPC_URL: string =
  process.env.SAS_RPC_URL || (SAS_CLUSTER === 'mainnet' ? 'https://api.mainnet-beta.solana.com' : 'https://api.devnet.solana.com');
export const SAS_RPC_WS_URL: string = process.env.SAS_RPC_WS_URL || SAS_RPC_URL.replace(/^http/, 'ws');
// Optional: JSON array of 64 bytes. Attestation publishing is disabled when absent.
// SAS credentials this project has published (comma-separated). Attestations under any of them verify as ours,
// so rotating the attester key doesn't orphan earlier proofs. The first is the original devnet credential.
export const SAS_KNOWN_CREDENTIALS: string[] = (process.env.SAS_KNOWN_CREDENTIALS || '6KPWMt2rsXYJ4NEsZkKRc1fySrRM42Zmeg3jXqUq2K4R')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
export const ATTESTER_SECRET_KEY: string | null = process.env.ATTESTER_SECRET_KEY || null;

// Workers
export const WORKERS_ENABLED: boolean = process.env.WORKERS_ENABLED !== 'false';
// OnchainNewToken stream; each message costs 0.1 credit.
export const LAUNCH_FEED_ENABLED: boolean = process.env.LAUNCH_FEED_ENABLED !== 'false';
// Live break-even tape (G2 OnchainTrade, 0.1 credit per trade). Opt-in: comma-separated mints, at most 5.
export const LIVE_TAPE_MINTS: string[] = (process.env.LIVE_TAPE_MINTS ?? '').split(',').map((m) => m.trim()).filter(Boolean).slice(0, 5);
// Stream messages per UTC day before the tape pauses (20,000 = 2,000 credits).
export const LIVE_TAPE_MAX_MSGS_PER_DAY: number = num(process.env.LIVE_TAPE_MAX_MSGS_PER_DAY, 20_000);

// Telegram delivery. The token is only read by src/lib/telegram/client.ts and never logged.
export const TELEGRAM_BOT_TOKEN: string | null = process.env.TELEGRAM_BOT_TOKEN || null;
// Channel @username or numeric chat id.
export const TELEGRAM_CHAT_ID: string | null = process.env.TELEGRAM_CHAT_ID || null;
export const ALERTS_ENABLED: boolean = process.env.ALERTS_ENABLED !== 'false';
export const ALERTS_ACTIVE: boolean = ALERTS_ENABLED && !!TELEGRAM_BOT_TOKEN && !!TELEGRAM_CHAT_ID;

const publicUrl = (name: string, fallback: string): string => {
  const raw = process.env[name] || fallback;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    console.error(`FATAL: ${name} is not a valid URL`);
    process.exit(1);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    console.error(`FATAL: ${name} must be http or https`);
    process.exit(1);
  }
  return u.toString().replace(/\/+$/, '');
};

// Base URL of the web app, used for links in outgoing messages.
export const PUBLIC_WEB_URL: string = publicUrl('PUBLIC_WEB_URL', 'http://localhost:3200');
// Public base URL of this API; Solana Actions need absolute icon and link URLs.
export const PUBLIC_API_URL: string = publicUrl('PUBLIC_API_URL', `http://localhost:${APP_PORT}`);

// Error log
export const ERROR_LOG_MAX_RECORDS: number = 10000;
export const ERROR_LOG_CLEANUP_INTERVAL: string = '0 * * * *';
