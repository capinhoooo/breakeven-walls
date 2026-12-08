import cron from 'node-cron';
import { prismaQuery } from '../lib/prisma.ts';
import { backfillToken } from '../lib/walls/trades.ts';
import { attestSnapshot, buildFullSnapshot } from '../lib/walls/snapshot.ts';
import { RECONSTRUCT_MAX_CREDITS } from '../config/main-config.ts';

let isRunning = false;

// One token at a time keeps us well under the 500 req/min plan limit.
const runBackfill = async (): Promise<void> => {
  if (isRunning) return;
  isRunning = true;
  try {
    const next = await prismaQuery.token.findFirst({
      where: { backfillState: 'queued' },
      orderBy: [{ curated: 'desc' }, { updatedAt: 'asc' }],
    });
    if (!next) return;
    const t0 = Date.now();
    console.log(`[Backfill] ${next.mint} starting`);
    const res = await backfillToken(next.mint, next.curated ? {} : { maxCalls: RECONSTRUCT_MAX_CREDITS });
    console.log(`[Backfill] ${next.mint} ${res.state} windows=${res.windows} calls=${res.calls} trades=${res.trades} in ${Date.now() - t0}ms${res.error ? ` error=${res.error}` : ''}`);
    if (res.state === 'done' || res.state === 'capped') {
      const snap = await buildFullSnapshot(next.mint);
      console.log(`[Backfill] ${next.mint} snapshot ${snap.id} coverage=${snap.coverage.toFixed(3)}`);
      const attested = await attestSnapshot(snap.id).catch((e) => (console.error('[Backfill] attest failed:', e), null));
      if (attested?.attestation) console.log(`[Backfill] ${next.mint} attested ${attested.attestation}`);
    }
  } catch (error) {
    console.error('[Backfill] Error:', error);
  } finally {
    isRunning = false;
  }
};

export const startBackfillWorker = (): void => {
  console.log('[Backfill] Worker scheduled: every minute');
  cron.schedule('* * * * *', runBackfill);
  runBackfill();
};
