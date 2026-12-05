import { prismaQuery } from '../prisma.ts';
import { poolOhlcv, tokenPools } from '../coingecko/onchain.ts';

// Completeness: our daily traded USD volume divided by the daily candle volume of the token's top
// base-side pools. We cover every pool, so a complete day reads at or above ~1; a day well below
// means trades are missing. Docs: /reference/pool-ohlcv-contract-address (day candles, limit <= 1000).

const POOLS = 3;
const MISSING_BELOW = 0.8;

export interface Completeness {
  pools: string[];
  daysCompared: number;
  medianRatio: number | null;
  /** Days where our volume is under 80% of the candles: candidates for missing trades. */
  lowDays: { day: string; ratio: number }[];
  complete: boolean;
  note: string;
}

type Source = { path: string; sha256: string; fetchedAt: string };

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export async function checkCompleteness(mint: string, sources: Source[]): Promise<Completeness> {
  const { body, path, sha256, fetchedAt } = await tokenPools(mint, 1);
  sources.push({ path, sha256, fetchedAt: fetchedAt.toISOString() });
  // Only pools where our token is the base, so candle volume is volume in our token's trades.
  const pools = body.data
    .filter((p) => p.relationships.base_token.data.id === `solana_${mint}`)
    .sort((a, b) => Number(b.attributes.reserve_in_usd ?? 0) - Number(a.attributes.reserve_in_usd ?? 0))
    .slice(0, POOLS)
    .map((p) => p.attributes.address);

  const candles = new Map<number, number>();
  for (const pool of pools) {
    const res = await poolOhlcv(pool, 'day', { limit: 1000 });
    sources.push({ path: res.path, sha256: res.sha256, fetchedAt: res.fetchedAt.toISOString() });
    for (const [t, , , , , v] of res.body.data.attributes.ohlcv_list) candles.set(t, (candles.get(t) ?? 0) + v);
  }

  // All stored rows, anomalous included, to match what the candles count.
  const ours = await prismaQuery.$queryRaw<{ d: number; v: number }[]>`
    SELECT extract(epoch from date_trunc('day', ts))::int AS d, sum(abs(qty * "priceUsd"))::float AS v
    FROM "Trade" WHERE mint = ${mint} GROUP BY 1`;
  const today = Math.floor(Date.now() / 86_400_000) * 86_400;

  const ratios: { day: number; ratio: number }[] = [];
  for (const { d, v } of ours) {
    const c = candles.get(d);
    // Today is partial on both sides; days with negligible candle volume say nothing.
    if (d >= today || !c || c < 100) continue;
    ratios.push({ day: d, ratio: v / c });
  }
  const lowDays = ratios
    .filter((r) => r.ratio < MISSING_BELOW)
    .map((r) => ({ day: new Date(r.day * 1000).toISOString().slice(0, 10), ratio: Math.round(r.ratio * 1000) / 1000 }));
  return {
    pools,
    daysCompared: ratios.length,
    medianRatio: median(ratios.map((r) => r.ratio)),
    lowDays,
    complete: ratios.length > 0 && lowDays.length === 0,
    // Measured on DOOMSDAY: 866 of 2,555 tx-wallets in one hour routed through the token both ways, netting removed 60% of raw volume.
    note: 'Low days mean missing trades or arbitrage routed through the token in one transaction, which per-transaction netting cancels and candles count twice.',
  };
}
