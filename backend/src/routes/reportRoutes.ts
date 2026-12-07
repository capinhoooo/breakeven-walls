import type { FastifyInstance, FastifyPluginCallback, FastifyReply, FastifyRequest } from 'fastify';
import { prismaQuery } from '../lib/prisma.ts';
import { handleError, handleNotFoundError } from '../utils/errorHandler.ts';
import { pooledStudy } from '../lib/walls/report.ts';
import type { StrengthResult } from '../lib/walls/strength.ts';
import type { CaseFile } from '../lib/walls/backtest.ts';

const WEEK = /^\d{4}-W\d{2}$/;

export const reportRoutes: FastifyPluginCallback = (app: FastifyInstance, _opts, done) => {
  app.get('/', async (_req: FastifyRequest, reply: FastifyReply) => {
    const rows = await prismaQuery.report.findMany({
      orderBy: { week: 'desc' },
      take: 52,
      select: { week: true, sha256: true, attestation: true, createdAt: true },
    });
    return reply.code(200).send({ success: true, error: null, data: rows });
  });

  // Live pooled study over the latest full snapshot of every curated token. On-demand rebuilds stay out,
  // so visitors cannot move the headline; the weekly report uses the same set.
  app.get('/study', async (_req: FastifyRequest, reply: FastifyReply) => {
    try {
      const latest = await prismaQuery.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT ON (s.mint) s.id FROM "Snapshot" s JOIN "Token" t ON t.mint = s.mint
        WHERE s.method = 'avg-v1' AND t.curated ORDER BY s.mint, s.day DESC`;
      const snaps = await prismaQuery.snapshot.findMany({
        where: { id: { in: latest.map((r) => r.id) } },
        include: { token: { select: { symbol: true, backfillState: true } } },
      });
      type Row = Parameters<typeof pooledStudy>[0][number];
      const rows: Row[] = [];
      for (const s of snaps) {
        const p = s.payload as { strength?: StrengthResult; validation?: Row['validation']; wallTest?: Row['wallTest'] };
        if (p.strength?.parts) rows.push({ mint: s.mint, symbol: s.token.symbol, s: p.strength, validation: p.validation ?? null, wallTest: p.wallTest ?? null, truncated: s.token.backfillState === 'capped' });
      }
      const study = pooledStudy(rows);
      // The biggest real wall touch (dollars sold on arrival) across complete curated tokens, for the home page.
      let featuredCase: { mint: string; symbol: string | null; baseline: number | null; case: CaseFile } | null = null;
      for (const s of snaps) {
        if (s.token.backfillState !== 'done') continue;
        const p = s.payload as { wallTest?: { caseFiles?: CaseFile[] }; sellPressure?: { baseline?: number | null } | null };
        for (const c of p.wallTest?.caseFiles ?? []) {
          if (!featuredCase || c.usdSold > featuredCase.case.usdSold) {
            featuredCase = { mint: s.mint, symbol: s.token.symbol, baseline: p.sellPressure?.baseline ?? null, case: c };
          }
        }
      }
      return reply.code(200).send({
        success: true,
        error: null,
        data: { ...study, featuredCase, snapshots: snaps.map((s) => ({ id: s.id, mint: s.mint, sha256: s.sha256, attestation: s.attestation })) },
      });
    } catch (err) {
      return handleError(reply, 500, 'Failed to compute study', 'STUDY_FAILED', err as Error);
    }
  });

  app.get('/latest', async (_req: FastifyRequest, reply: FastifyReply) => {
    const r = await prismaQuery.report.findFirst({ orderBy: { week: 'desc' } });
    if (!r) return handleNotFoundError(reply, 'Report');
    return reply.code(200).send({ success: true, error: null, data: r });
  });

  app.get('/:week', async (req: FastifyRequest<{ Params: { week: string } }>, reply: FastifyReply) => {
    if (!WEEK.test(req.params.week)) return handleError(reply, 400, 'week must look like 2026-W50', 'INVALID_WEEK');
    const r = await prismaQuery.report.findUnique({ where: { week: req.params.week } });
    if (!r) return handleNotFoundError(reply, 'Report');
    return reply.code(200).send({ success: true, error: null, data: r });
  });

  done();
};
