import cron from 'node-cron';
import { ALERTS_ACTIVE } from '../config/main-config.ts';
import { checkWallAlerts } from '../lib/alerts/wallAlerts.ts';

let isRunning = false;

const runAlerts = async (): Promise<void> => {
  if (isRunning) {
    console.log('[Alerts] Previous run still active, skipping...');
    return;
  }
  isRunning = true;
  try {
    const r = await checkWallAlerts();
    if (r.sent || r.failed) console.log(JSON.stringify({ level: 'info', msg: 'alerts: run done', ...r }));
  } catch (error) {
    console.error('[Alerts] Error:', error);
  } finally {
    isRunning = false;
  }
};

export const startAlertWorker = (): void => {
  if (!ALERTS_ACTIVE) {
    console.log('[Alerts] Disabled (ALERTS_ENABLED=false or Telegram not configured)');
    return;
  }
  console.log('[Alerts] Worker scheduled: every 10 minutes');
  cron.schedule('*/10 * * * *', runAlerts);
};
