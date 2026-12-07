import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { prismaQuery } from '../lib/prisma.ts';
import { handleError, handleNotFoundError } from '../utils/errorHandler.ts';
import { canonicalJson, sha256Hex } from '../lib/walls/snapshot.ts';
import { readAttestation } from '../lib/solana/attest.ts';
import { SAS_CLUSTER } from '../config/main-config.ts';

type IdParams = { Params: { id: string } };
const CUID = /^c[a-z0-9]{20,32}$/;

export const snapshotRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.get('/:id', async (req: FastifyRequest<IdParams>, reply: FastifyReply) => {
    if (!CUID.test(req.params.id)) return handleError(reply, 400, 'Invalid snapshot id', 'INVALID_ID');
    const snap = await prismaQuery.snapshot.findUnique({ where: { id: req.params.id } });
    if (!snap) return handleNotFoundError(reply, 'Snapshot');
    return reply.code(200).send({ success: true, error: null, data: snap });
  });

  // Recompute the payload hash and compare it with the one anchored on Solana.
  app.get(
    '/:id/verify',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req: FastifyRequest<IdParams>, reply: FastifyReply) => {
      if (!CUID.test(req.params.id)) return handleError(reply, 400, 'Invalid snapshot id', 'INVALID_ID');
      try {
        const snap = await prismaQuery.snapshot.findUnique({ where: { id: req.params.id } });
        if (!snap) return handleNotFoundError(reply, 'Snapshot');
        const recomputed = sha256Hex(canonicalJson(snap.payload));
        const onchain = snap.attestation ? await readAttestation(snap.attestation) : null;
        const onchainHash = (onchain?.data as { sha256?: string } | undefined)?.sha256 ?? null;
        return reply.code(200).send({
          success: true,
          error: null,
          data: {
            id: snap.id,
            storedSha256: snap.sha256,
            recomputedSha256: recomputed,
            payloadMatches: recomputed === snap.sha256,
            attestation: snap.attestation,
            attestTx: snap.attestTx,
            cluster: SAS_CLUSTER,
            onchainSha256: onchainHash,
            onchainMatches: onchainHash ? onchainHash === recomputed : null,
            onchain,
          },
        });
      } catch (err) {
        return handleError(reply, 502, 'Failed to verify snapshot', 'VERIFY_FAILED', err as Error);
      }
    }
  );

  done();
};
