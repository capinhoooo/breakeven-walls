import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { loadCardInput, renderCard } from '../lib/og/render.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';
import { handleError, handleNotFoundError } from '../utils/errorHandler.ts';
import { sha256Hex } from '../lib/walls/snapshot.ts';
import { walletBasis } from '../lib/walls/walletBasis.ts';
import { verifyCardToken } from '../lib/cardToken.ts';

type MintParams = { Params: { mint: string } };
type YouParams = { Params: { mint: string; address: string } };

const MAX_ENTRIES = 200;
const cache = new Map<string, Buffer>();
const inflight = new Map<string, Promise<Buffer>>();
// Personal cards get their own cache so they cannot evict the public token cards.
const YOU_MAX = 100;
const youCache = new Map<string, Buffer>();
const youInflight = new Map<string, Promise<Buffer>>();

