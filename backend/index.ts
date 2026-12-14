// Long-running server: the shared app plus background workers.
import { app } from './src/app.ts';
import { API_TIER, APP_PORT, LAUNCH_FEED_ENABLED, READ_ONLY, WORKERS_ENABLED } from './src/config/main-config.ts';
import { warmTokenCaches } from './src/routes/tokenRoutes.ts';
import { startErrorLogCleanupWorker } from './src/workers/errorLogCleanup.ts';
import { startBackfillWorker } from './src/workers/backfillWorker.ts';
import { startSnapshotWorker } from './src/workers/snapshotWorker.ts';
import { startLaunchFeedWorker, stopLaunchFeedWorker } from './src/workers/launchFeedWorker.ts';
import { startLiveTapeWorker, stopLiveTapeWorker } from './src/workers/liveTapeWorker.ts';
import { startReportWorker } from './src/workers/reportWorker.ts';
import { startAlertWorker } from './src/workers/alertWorker.ts';
import { prismaQuery } from './src/lib/prisma.ts';

const start = async (): Promise<void> => {
  try {
    startErrorLogCleanupWorker();
    if (READ_ONLY) console.log(`No paid CoinGecko key (${API_TIER}): read-only mode, stored snapshots and reports plus live public prices and candles`);
    if (WORKERS_ENABLED && !READ_ONLY) {
      startBackfillWorker();
      startSnapshotWorker();
      if (LAUNCH_FEED_ENABLED) startLaunchFeedWorker();
      startLiveTapeWorker().catch((err) => console.error('[LiveTape] start failed:', err));
      startReportWorker();
    }
    // Alerts only need public prices, so they run without a paid key too.
    if (WORKERS_ENABLED) startAlertWorker();
    await app.listen({ port: APP_PORT, host: '0.0.0.0' });
    console.log(`Server started on http://localhost:${APP_PORT}`);
    warmTokenCaches().catch((err) => console.warn('[TokenCaches] warmup failed:', err));
  } catch (error) {
    console.log('Error starting server: ', error);
    process.exit(1);
  }
};

// Close the WebSocket and DB pool cleanly on deploy restarts.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    stopLaunchFeedWorker();
    stopLiveTapeWorker();
    await app.close().catch(() => undefined);
    await prismaQuery.$disconnect().catch(() => undefined);
    process.exit(0);
  });
}

start();
