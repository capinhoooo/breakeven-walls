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
const samplePending = new Map<string, Promise<string | null>>();
// The pick aggregates every trade of the token (about 1M rows on big ones), so pages never wait long for it.
const SAMPLE_MAX_WAIT_MS = 1_500;

async function sampleHolder(mint: string): Promise<string | null> {
  const hit = sampleCache.get(mint);
  if (hit && Date.now() - hit.at < 6 * 3_600_000) return hit.wallet;
  let job = samplePending.get(mint);
  if (!job) {
    job = pickSampleHolder(mint)
      .catch(() => null)
      .finally(() => samplePending.delete(mint));
    samplePending.set(mint, job);
  }
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), SAMPLE_MAX_WAIT_MS));
  return (await Promise.race([job, timeout])) ?? hit?.wallet ?? null;
}

/** Fills caches for curated tokens in the background, so the first visitor gets live prices and a sample holder. */
export async function warmTokenCaches(): Promise<void> {
  const tokens = await prismaQuery.token.findMany({ where: { curated: true }, select: { mint: true } });
  await livePrices(tokens.map((t) => t.mint));
  // One at a time: each pick is a heavy aggregate.
  for (const t of tokens) {
    await sampleHolder(t.mint);
    await samplePending.get(t.mint);
  }
}

async function pickSampleHolder(mint: string): Promise<string | null> {
  // Prefer a holder still underwater (average buy above today's price): the case the wallet check is for.
  const price = ((await latestSnapshot(mint, 'avg-v1'))?.payload as { distribution?: { price?: number } } | undefined)?.distribution?.price ?? 0;
  // Candidates: the 50 biggest net buyers in the latest 5,000 trades (likely still holding); each is then totalled
  // through the (mint, wallet) index, so the cost stays bounded on tokens with a million trades.
  const rows = await prismaQuery.$queryRaw<{ wallet: string }[]>`
    WITH cand AS (
      SELECT wallet FROM (SELECT wallet, qty FROM "Trade" WHERE mint = ${mint} AND NOT anomalous ORDER BY ts DESC LIMIT 5000) r
      GROUP BY wallet HAVING SUM(qty) > 0 ORDER BY SUM(qty) DESC LIMIT 50
    )
    SELECT c.wallet FROM cand c
    CROSS JOIN LATERAL (
      SELECT COUNT(*) AS n, SUM(qty) AS held,
        SUM(CASE WHEN qty > 0 THEN qty * "priceUsd" ELSE 0 END) / NULLIF(SUM(CASE WHEN qty > 0 THEN qty ELSE 0 END), 0) AS avg_buy
      FROM (SELECT qty, "priceUsd" FROM "Trade" t WHERE t.mint = ${mint} AND t.wallet = c.wallet AND NOT t.anomalous LIMIT 201) x
    ) a
    WHERE a.n <= 200 AND a.held > 0
    ORDER BY (a.avg_buy > ${price}) DESC, a.held DESC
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

const upstream = (reply: FastifyReply, err: unknown, what: string) => {
  if (err instanceof CoinGeckoError && err.status === 404) return handleError(reply, 404, 'Token not found on CoinGecko', 'TOKEN_NOT_FOUND');
  if (err instanceof CoinGeckoBusy) return handleError(reply, 503, 'Our data source is busy, try again in a minute', 'BUSY');
  if (err instanceof CoinGeckoError && err.status === 503) return handleError(reply, 503, 'Live data is off in read-only mode; stored snapshots only', 'READ_ONLY');
  return handleError(reply, 502, `Failed to load ${what}`, 'UPSTREAM_ERROR', err as Error);
};

export const tokenRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  // Curated leaderboard: biggest wall close to price, from the latest full snapshots.
  app.get('/', async (_req: FastifyRequest, reply: FastifyReply) => {
    try {
      const tokens = await prismaQuery.token.findMany({
        where: { curated: true },
        select: { mint: true, symbol: true, name: true, imageUrl: true, launchpad: true, backfillState: true, tradeCount: true, firstPoolAt: true, holderCount: true },
      });
      const [snaps, live] = await Promise.all([Promise.all(tokens.map((t) => latestSnapshot(t.mint, 'avg-v1'))), livePrices(tokens.map((t) => t.mint))]);
      const rows = tokens.map((t, i) => {
        const p = snaps[i]?.payload as
          | {
              distribution?: { price?: number; walls?: { lo: number; hi: number; pctFloat: number; distancePct: number }[]; coverage?: number };
              strength?: { ratio: number | null; enough: boolean };
              sellPressure?: { walls?: { lo: number; usd: number }[] } | null;
            }
          | undefined;
        // A capped backfill misses recent trades, so its walls describe old holders: hide them.
        const historyComplete = t.backfillState === 'done';
        // Measured from the live price when we have one, so distances stay true after the snapshot ages.
        const price = live.get(t.mint)?.price ?? p?.distribution?.price ?? null;
        const walls = p?.distribution?.walls ?? [];
        const wall = historyComplete ? ((price ? wallsAbove(walls, price) : walls.slice().sort((a, b) => a.distancePct - b.distancePct))[0] ?? null) : null;
        return {
          ...t,
          historyComplete,
          snapshotId: snaps[i]?.id ?? null,
          snapshotAt: snaps[i]?.createdAt ?? null,
          livePrice: live.get(t.mint) ?? null,
          coverage: p?.distribution?.coverage ?? null,
          nearestWall: wall,
          strength: historyComplete && p?.strength?.enough ? p.strength.ratio : null,
          // Dollars likely sold within 4h if price reaches the nearest wall (see sellPressure in the snapshot).
          nearestSellUsd: wall ? (p?.sellPressure?.walls?.find((w) => w.lo === wall.lo)?.usd ?? null) : null,
        };
      });
      return ok(reply, rows);
    } catch (err) {
      return handleError(reply, 500, 'Failed to list tokens', 'LIST_FAILED', err as Error);
    }
  });

  app.get('/:mint', async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
    const { mint } = req.params;
    if (!isSolanaAddress(mint)) return badMint(reply);
    try {
      let token = await prismaQuery.token.findUnique({ where: { mint }, include: { pools: { orderBy: { reserveUsd: 'desc' }, take: 10 } } });
      if (!token?.symbol) {
        await syncTokenMeta(mint);
        token = await prismaQuery.token.findUnique({ where: { mint }, include: { pools: { orderBy: { reserveUsd: 'desc' }, take: 10 } } });
      }
      const snaps = await prismaQuery.snapshot.findMany({
        where: { mint },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, method: true, day: true, coverage: true, sha256: true, attestation: true, createdAt: true },
      });
      return ok(reply, { token, snapshots: snaps, activity: await poolActivity(mint), sampleHolder: await sampleHolder(mint) });
    } catch (err) {
      return upstream(reply, err, 'token');
    }
  });

  // Walls: the full reconstruction when one exists, otherwise a fresh top-wallet sample.
  app.get(
    '/:mint/walls',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req: FastifyRequest<MintParams & { Querystring: { mode?: string } }>, reply: FastifyReply) => {
      const { mint } = req.params;
      if (!isSolanaAddress(mint)) return badMint(reply);
      const mode = req.query.mode ?? 'auto';
      if (!['auto', 'full', 'sampled'].includes(mode)) return handleError(reply, 400, 'mode must be auto, full or sampled', 'INVALID_MODE');
      try {
        if (mode !== 'sampled') {
          const full = await latestSnapshot(mint, 'avg-v1');
          if (full) {
            const token = await prismaQuery.token.findUnique({ where: { mint }, select: { backfillState: true } });
            // Outside the hashed payload so the attested snapshot still verifies.
            const historyComplete = token?.backfillState === 'done';
            const live = (await livePrices([mint])).get(mint) ?? null;
            return ok(reply, { id: full.id, sha256: full.sha256, attestation: full.attestation, historyComplete, live, ...(full.payload as object) });
          }
          if (mode === 'full') return handleError(reply, 404, 'No full reconstruction for this token yet', 'NO_FULL_SNAPSHOT');
        }
        const cached = await latestSnapshot(mint, 'sampled-v1');
        // Read-only mode serves the last stored sample at any age.
        const fresh = cached && (READ_ONLY || Date.now() - cached.createdAt.getTime() < SAMPLED_MAX_AGE_MS);
        const snap = fresh ? cached : await buildSampledSnapshot(mint);
        const live = (await livePrices([mint])).get(mint) ?? null;
        return ok(reply, { id: snap.id, sha256: snap.sha256, attestation: snap.attestation, live, ...(snap.payload as object) });
      } catch (err) {
        return upstream(reply, err, 'walls');
      }
    }
  );

  // Spends credits on arbitrary mints, so it shares the walls limit.
  app.get('/:mint/estimate', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
    const { mint } = req.params;
    if (!isSolanaAddress(mint)) return badMint(reply);
    try {
      const est = await estimateBackfill(mint);
      if (!est) return handleError(reply, 404, 'No pools found for this token', 'NO_POOLS');
      return ok(reply, { ...est, maxCredits: RECONSTRUCT_MAX_CREDITS, allowed: est.estCredits <= RECONSTRUCT_MAX_CREDITS });
    } catch (err) {
      return upstream(reply, err, 'estimate');
    }
  });

  // Queue a full reconstruction. Public but capped: per-IP rate limit, a daily global cap and a credit ceiling.
  app.post(
    '/:mint/reconstruct',
    { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } },
    async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
      const { mint } = req.params;
      if (!isSolanaAddress(mint)) return badMint(reply);
      try {
        const existing = await prismaQuery.token.findUnique({ where: { mint } });
        if (existing && ['queued', 'running', 'done', 'capped'].includes(existing.backfillState)) {
          return ok(reply, { state: existing.backfillState, queued: false });
        }
        const since = new Date(Date.now() - 86_400_000);
        const today = await prismaQuery.token.count({ where: { curated: false, backfillState: { not: 'idle' }, updatedAt: { gte: since } } });
        if (today >= RECONSTRUCT_DAILY_CAP) return handleError(reply, 429, 'Daily reconstruction limit reached', 'DAILY_CAP');
        const est = await estimateBackfill(mint);
        if (!est) return handleError(reply, 404, 'No pools found for this token', 'NO_POOLS');
        if (est.estCredits > RECONSTRUCT_MAX_CREDITS) {
          return handleError(reply, 422, 'Token history is too large for an on-demand reconstruction', 'TOO_LARGE', null, est);
        }
        // Re-count and queue under a transaction-scoped advisory lock so parallel requests cannot all pass the cap.
        const queued = await prismaQuery.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(7340001)`;
          const n = await tx.token.count({ where: { curated: false, backfillState: { not: 'idle' }, updatedAt: { gte: since } } });
          if (n >= RECONSTRUCT_DAILY_CAP) return false;
          await tx.token.upsert({ where: { mint }, create: { mint, backfillState: 'queued' }, update: { backfillState: 'queued', backfillError: null } });
          return true;
        });
        if (!queued) return handleError(reply, 429, 'Daily reconstruction limit reached', 'DAILY_CAP');
        return ok(reply, { state: 'queued', queued: true, estimate: est });
      } catch (err) {
        return upstream(reply, err, 'reconstruction');
      }
    }
  );

  app.get(
    '/:mint/ohlcv',
    async (req: FastifyRequest<MintParams & { Querystring: { tf?: string } }>, reply: FastifyReply) => {
      const { mint } = req.params;
      if (!isSolanaAddress(mint)) return badMint(reply);
      const tf = req.query.tf ?? 'day';
      if (tf !== 'day' && tf !== 'hour') return handleError(reply, 400, 'tf must be day or hour', 'INVALID_TIMEFRAME');
      try {
        // Stored pool rankings go stale after migrations (PAID's chart showed a pool idle since September),
        // so the chart asks CoinGecko for the token's most liquid pool at request time.
        const aggregate = tf === 'hour' ? 4 : 1;
        // Token-level candles need a paid plan; otherwise take the live top pool (sorted by volume and liquidity)
        // and price this token in it (token=mint), which the free tiers serve.
        const res =
          API_TIER === 'pro'
            ? await tokenOhlcv(mint, tf, { aggregate })
            : await tokenPools(mint, 1).then((p) => {
                const top = p.body.data[0]?.attributes.address;
                if (!top) throw new CoinGeckoError('No pools for this token', 404, `/tokens/${mint}/pools`);
                return poolOhlcv(top, tf, { token: mint, aggregate, limit: 300 });
              });
        const candles = res.body.data.attributes.ohlcv_list
          .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
          .sort((a, b) => a.time - b.time);
        if (!candles.length) return handleError(reply, 404, 'No price history for this token', 'NO_CANDLES');
        return ok(reply, { pool: null, dex: null, candles, source: { path: res.path, sha256: res.sha256 } });
      } catch (err) {
        return upstream(reply, err, 'candles');
      }
    }
  );

  app.get('/:mint/holders-chart', async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
    const { mint } = req.params;
    if (!isSolanaAddress(mint)) return badMint(reply);
    try {
      const res = await holdersChart(mint, 'max');
      return ok(reply, { points: res.body.data.attributes.token_holders_list, source: { path: res.path, sha256: res.sha256 } });
    } catch (err) {
      return upstream(reply, err, 'holder history');
    }
  });

  done();
};
