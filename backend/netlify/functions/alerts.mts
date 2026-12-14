// Netlify Scheduled Function: one Telegram wall-alert pass every 30 minutes (scheduled runs are capped at 30s).
import '../../dotenv.ts';
import { ALERTS_ACTIVE } from '../../src/config/main-config.ts';
import { checkWallAlerts } from '../../src/lib/alerts/wallAlerts.ts';

export default async (): Promise<void> => {
  if (!ALERTS_ACTIVE) return;
  const r = await checkWallAlerts();
  console.log(JSON.stringify({ level: 'info', msg: 'alerts: run done', ...r }));
};

export const config = { schedule: '*/30 * * * *' };
