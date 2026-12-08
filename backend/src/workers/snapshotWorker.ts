import cron from 'node-cron';
import { prismaQuery } from '../lib/prisma.ts';
import { backfillToken } from '../lib/walls/trades.ts';
import { attestSnapshot, buildFullSnapshot } from '../lib/walls/snapshot.ts';
import { purgeExpiredCache } from '../lib/coingecko/client.ts';

let isRunning = false;

// Daily: pull new trades since the checkpoint, then rebuild each full snapshot.
export const runDaily = async (): Promise<void> => {
  if (isRunning) {
    console.log('[Snapshot] Previous run still active, skipping...');
    return;
  }
  isRunning = true;
  try {
    const purged = await purgeExpiredCache();
    // Curated only: refreshing on-demand tokens daily would let anyone pick tokens we pay for every day.
    const tokens = await prismaQuery.token.findMany({ where: { backfillState: 'done', curated: true }, select: { mint: true } });
    console.log(`[Snapshot] ${tokens.length} tokens, purged ${purged} cache rows`);
    for (const { mint } of tokens) {
      try {
        const res = await backfillToken(mint);
        if (res.state === 'paused' || res.state === 'failed') {
          console.warn(`[Snapshot] ${mint} incremental ${res.state} ${res.error ?? ''}`);
          continue;
        }
        const snap = await buildFullSnapshot(mint);
        console.log(`[Snapshot] ${mint} +${res.trades} trades, snapshot ${snap.id}`);
        await attestSnapshot(snap.id).catch((e) => console.error(`[Snapshot] ${mint} attest failed:`, e));
      } catch (err) {
        console.error(`[Snapshot] ${mint} failed:`, err);
      }
    }
  } catch (error) {
    console.error('[Snapshot] Error:', error);
  } finally {
    isRunning = false;
  }
};

export const startSnapshotWorker = (): void => {
  console.log('[Snapshot] Worker scheduled: daily 01:00 UTC');
  cron.schedule('0 1 * * *', runDaily, { timezone: 'Etc/UTC' });
};
