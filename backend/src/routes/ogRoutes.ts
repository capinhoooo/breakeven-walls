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

const cacheGet = (key: string): Buffer | undefined => {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
};

const cacheSet = (key: string, png: Buffer): void => {
  cache.set(key, png);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
};

export const ogRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.get(
    '/token/:mint.png',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req: FastifyRequest<MintParams>, reply: FastifyReply) => {
      const { mint } = req.params;
      if (!isSolanaAddress(mint)) return handleError(reply, 400, 'Invalid mint address', 'INVALID_MINT');
      try {
        const input = await loadCardInput(mint);
        if (!input) return handleNotFoundError(reply, 'Token');
        const { token, snap, payload, priceKey } = input;

        // Snapshot hash pins the numbers; token metadata is folded in so a rename busts the entry.
        const key = sha256Hex(`${snap?.sha256 ?? `none:${mint}`}|${priceKey}|${token.symbol ?? ''}|${token.name ?? ''}`);
        let png = cacheGet(key);
        if (!png) {
          let job = inflight.get(key);
          if (!job) {
            job = renderCard(payload, token).finally(() => inflight.delete(key));
            inflight.set(key, job);
          }
          png = await job;
          cacheSet(key, png);
        }

        return reply
          .code(200)
          .header('Content-Type', 'image/png')
          .header('Cache-Control', 'public, max-age=300')
          .header('X-Content-Type-Options', 'nosniff')
          .send(png);
      } catch (err) {
        return handleError(reply, 500, 'Failed to render card', 'OG_RENDER_FAILED', err as Error, { mint });
      }
    }
  );

  // Personal card for Solana Actions: the same walls with the wallet's own break-even line.
  // Only reachable with the short-lived token the signature-verified blink step issues.
  app.get(
    '/token/:mint/you/:address.png',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req: FastifyRequest<YouParams & { Querystring: { exp?: string; t?: string } }>, reply: FastifyReply) => {
      const { mint, address } = req.params;
      if (!isSolanaAddress(mint) || !isSolanaAddress(address)) return handleError(reply, 400, 'Invalid address', 'INVALID_ADDRESS');
      if (!verifyCardToken(mint, address, req.query.exp, req.query.t)) return handleError(reply, 403, 'Card link expired or invalid', 'CARD_TOKEN');
      try {
        const input = await loadCardInput(mint);
        if (!input) return handleNotFoundError(reply, 'Token');
        const b = await walletBasis(address, mint, { walletTrades: true });
        const you = b.basis !== null ? { basis: b.basis, deeperPct: b.deeperPct } : null;
        const key = sha256Hex(`you|${input.snap?.sha256 ?? `none:${mint}`}|${input.priceKey}|${address}|${you?.basis ?? 'none'}|${input.token.symbol ?? ''}`);
        let png = youCache.get(key);
        if (!png) {
          let job = youInflight.get(key);
          if (!job) {
            job = renderCard(input.payload, input.token, you).finally(() => youInflight.delete(key));
            youInflight.set(key, job);
          }
          png = await job;
          youCache.set(key, png);
          if (youCache.size > YOU_MAX) youCache.delete(youCache.keys().next().value!);
        }
        return reply
          .code(200)
          .header('Content-Type', 'image/png')
          .header('Cache-Control', 'private, max-age=600')
          .header('Access-Control-Allow-Origin', '*')
          .header('X-Content-Type-Options', 'nosniff')
          .send(png);
      } catch (err) {
        return handleError(reply, 500, 'Failed to render card', 'OG_RENDER_FAILED', err as Error, { mint });
      }
    }
  );

  done();
};
