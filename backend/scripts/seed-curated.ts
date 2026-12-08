// Seed the curated set from the CoinGecko pools megafilter, then queue full reconstructions.
// Usage: bun scripts/seed-curated.ts [--count 40] [--max-credits 3000] [--dry]
// Docs: https://docs.coingecko.com/reference/pools-megafilter (Analyst+, 20 pools per page)
import '../dotenv.ts';
import { cgGet } from '../src/lib/coingecko/client.ts';
import { estimateBackfill, syncTokenMeta } from '../src/lib/walls/trades.ts';
import { MAX_TRADES_PER_TOKEN } from '../src/config/main-config.ts';
import { prismaQuery } from '../src/lib/prisma.ts';

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const COUNT = arg('count', 40);
const MAX_CREDITS = arg('max-credits', 3_000);
const DRY = process.argv.includes('--dry');

// Wrapped SOL and the main stables are never interesting walls.
const SKIP = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
]);

