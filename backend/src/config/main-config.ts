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

