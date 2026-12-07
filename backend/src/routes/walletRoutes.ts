import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { handleError } from '../utils/errorHandler.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';
import { walletBasis } from '../lib/walls/walletBasis.ts';

type Params = { Params: { address: string; mint: string } };

export const walletRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  // "You are here": the wallet's own entry versus the token's walls.
  app.get(
    '/:address/basis/:mint',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req: FastifyRequest<Params>, reply: FastifyReply) => {
      const { address, mint } = req.params;
      if (!isSolanaAddress(address) || !isSolanaAddress(mint)) {
        return handleError(reply, 400, 'Invalid Solana address', 'INVALID_ADDRESS');
      }
      try {
        const data = await walletBasis(address, mint);
        return reply.code(200).send({ success: true, error: null, data });
      } catch (err) {
        return handleError(reply, 502, 'Failed to load wallet basis', 'UPSTREAM_ERROR', err as Error);
      }
    }
  );

  done();
};
