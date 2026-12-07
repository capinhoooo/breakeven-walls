import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { prismaQuery } from '../lib/prisma.ts';
import { handleError } from '../utils/errorHandler.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';
import { buildSampledSnapshot, latestSnapshot } from '../lib/walls/snapshot.ts';
import { estimateBackfill, syncTokenMeta } from '../lib/walls/trades.ts';
import { holdersChart, poolOhlcv, tokenOhlcv, tokenPools } from '../lib/coingecko/onchain.ts';
import { CoinGeckoBusy, CoinGeckoError } from '../lib/coingecko/client.ts';
import { API_TIER, READ_ONLY, RECONSTRUCT_MAX_CREDITS } from '../config/main-config.ts';
import { livePrices, wallsAbove } from '../lib/walls/livePrice.ts';

type MintParams = { Params: { mint: string } };

const ok = (reply: FastifyReply, data: unknown) => reply.code(200).send({ success: true, error: null, data });

const SAMPLED_MAX_AGE_MS = 30 * 60_000;
const RECONSTRUCT_DAILY_CAP = 25;

// A real current holder with a short recorded history, offered as "try a real holder" in the wallet check.
const sampleCache = new Map<string, { at: number; wallet: string | null }>();
async function sampleHolder(mint: string): Promise<string | null> {
  const hit = sampleCache.get(mint);
  if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.wallet;
  // Prefer a holder still underwater (average buy above today's price): the case the wallet check is for.
  const price = ((await latestSnapshot(mint, 'avg-v1'))?.payload as { distribution?: { price?: number } } | undefined)?.distribution?.price ?? 0;
  const rows = await prismaQuery.$queryRaw<{ wallet: string }[]>`
    SELECT wallet FROM "Trade" WHERE mint = ${mint} AND NOT anomalous
    GROUP BY wallet HAVING COUNT(*) <= 200 AND SUM(qty) > 0
    ORDER BY (SUM(CASE WHEN qty > 0 THEN qty * "priceUsd" ELSE 0 END) / NULLIF(SUM(CASE WHEN qty > 0 THEN qty ELSE 0 END), 0) > ${price}) DESC,
      SUM(qty) DESC
    LIMIT 1`;
  const wallet = rows[0]?.wallet ?? null;
  if (sampleCache.size > 500) sampleCache.clear();
  sampleCache.set(mint, { at: Date.now(), wallet });
  return wallet;
}

// Trading activity on the token's busiest base-side pool. unique_traders (CoinGecko, Dec 2026) counts
// distinct wallets per window; pools are not summed because one wallet can trade several.
async function poolActivity(mint: string) {
  try {
    const res = await tokenPools(mint, 1);
    const pool = res.body.data.find((p) => p.relationships.base_token.data.id === `solana_${mint}`);
    if (!pool) return null;
    const tx = pool.attributes.transactions;
    const w = (k: string) => (tx[k] ? { traders: tx[k]!.unique_traders ?? null, buys: tx[k]!.buys, sells: tx[k]!.sells } : null);
    return { pool: pool.attributes.address, h1: w('h1'), h24: w('h24'), source: { path: res.path, sha256: res.sha256 } };
  } catch (err) {
    // Activity is a side panel: the token page still loads without it.
    console.warn(`[token] pool activity unavailable for ${mint}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

const badMint = (reply: FastifyReply) => handleError(reply, 400, 'Invalid Solana mint address', 'INVALID_MINT');

