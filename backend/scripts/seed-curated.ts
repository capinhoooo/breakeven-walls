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

interface MegaPool {
  attributes: { name: string; pool_created_at: string; reserve_in_usd: string };
  relationships: { base_token: { data: { id: string } }; dex: { data: { id: string } } };
}

// Cohorts: mid-size pump.fun graduates (fit the trade cap), larger graduates, older long-tail tokens.
const QUERIES: Record<string, string | number | undefined>[] = [
  {
    dexes: 'pumpswap', pool_created_hour_min: 14 * 24, pool_created_hour_max: 90 * 24,
    reserve_in_usd_min: 20_000, reserve_in_usd_max: 400_000, h24_volume_usd_min: 20_000, h24_volume_usd_max: 600_000,
    tx_count_min: 150, tx_count_max: 6_000, checks: undefined, // GT score filter leaves ~3 pools here
  },
  { dexes: 'pumpswap', pool_created_hour_min: 7 * 24, pool_created_hour_max: 120 * 24, reserve_in_usd_min: 25_000 },
  { pool_created_hour_min: 30 * 24, pool_created_hour_max: 365 * 24, reserve_in_usd_min: 50_000 },
];

// Tokens already curated are skipped so a re-run only adds new ones.
const have = new Set((await prismaQuery.token.findMany({ where: { curated: true }, select: { mint: true } })).map((t) => t.mint));
// Dollar-pegged bases have no break-even walls worth showing.
const STABLE_BASE = /^[A-Z]?USD[A-Z]?\b/i;
const candidates = new Map<string, { pool: string; dex: string }>();
for (const q of QUERIES) {
  for (let page = 1; page <= 5 && candidates.size < COUNT * 3; page++) {
    const { body } = await cgGet<{ data: MegaPool[] }>('/onchain/pools/megafilter', {
      networks: 'solana',
      checks: 'good_gt_score',
      tx_count_min: 300,
      tx_count_duration: '24h',
      sort: 'h24_volume_usd_desc',
      page,
      ...q,
    });
    for (const p of body.data) {
      const mint = p.relationships.base_token.data.id.replace(/^solana_/, '');
      if (SKIP.has(mint) || have.has(mint) || candidates.has(mint) || STABLE_BASE.test(p.attributes.name)) continue;
      candidates.set(mint, { pool: p.attributes.name, dex: p.relationships.dex.data.id });
    }
    if (body.data.length < 20) break;
  }
}
console.log(`${candidates.size} candidate tokens`);

let picked = 0;
let budget = 0;
for (const [mint, c] of candidates) {
  if (picked >= COUNT) break;
  const est = await estimateBackfill(mint);
  // The estimate comes from 24h activity and ran 2x+ low on busy launches, so keep a wide margin under the trade cap.
  if (!est || est.estCredits > MAX_CREDITS || est.estTrades > MAX_TRADES_PER_TOKEN / 3) {
    console.log(`skip ${c.pool.padEnd(22)} est=${est?.estCredits ?? 'n/a'} credits trades=${est?.estTrades ?? 'n/a'}`);
    continue;
  }
  picked++;
  budget += est.estCredits;
  console.log(`pick ${c.pool.padEnd(22)} ${mint} ${c.dex.padEnd(12)} age=${est.ageDays}d estTrades=${est.estTrades} estCredits=${est.estCredits}`);
  if (DRY) continue;
  await prismaQuery.token.upsert({ where: { mint }, create: { mint, curated: true, backfillState: 'queued' }, update: { curated: true, backfillState: 'queued' } });
  await syncTokenMeta(mint);
}
console.log(`${picked} tokens ${DRY ? 'would be' : ''} queued, estimated ${budget} credits`);
process.exit(0);
