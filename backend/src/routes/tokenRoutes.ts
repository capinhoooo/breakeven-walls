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

