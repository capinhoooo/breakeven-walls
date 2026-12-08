import cron from 'node-cron';
import { attestReport, buildWeeklyReport } from '../lib/walls/report.ts';
import { postWeeklyReport } from '../lib/alerts/reportPost.ts';

let isRunning = false;

const runReport = async (): Promise<void> => {
  if (isRunning) return;
  isRunning = true;
  try {
    const r = await buildWeeklyReport();
    console.log(`[Report] ${r.week} built (${r.sha256.slice(0, 12)})`);
    const a = await attestReport(r.week);
    if (a.attestation) console.log(`[Report] ${r.week} attested ${a.attestation}`);
    await postWeeklyReport(r.week);
  } catch (error) {
    console.error('[Report] Error:', error);
  } finally {
    isRunning = false;
  }
};

// Monday 03:00 UTC, after the daily snapshot run.
export const startReportWorker = (): void => {
  console.log('[Report] Worker scheduled: Monday 03:00 UTC');
  cron.schedule('0 3 * * 1', runReport, { timezone: 'Etc/UTC' });
};
