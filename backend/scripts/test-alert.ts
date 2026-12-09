// Usage: bun scripts/test-alert.ts <mint> [--send] [--png <path>]
// Dry run by default: prints the alert for the mint's latest avg-v1 snapshot and live price.
import '../dotenv.ts';
import { writeFile } from 'node:fs/promises';
import { prismaQuery } from '../src/lib/prisma.ts';
import { latestSnapshot } from '../src/lib/walls/snapshot.ts';
import { tokenPrices } from '../src/lib/coingecko/onchain.ts';
import { renderCard } from '../src/lib/og/render.ts';
import { visibleLength, MAX_CAPTION } from '../src/lib/telegram/client.ts';
import { ALERT_MIN_WALL_PCT, alertCaption, deliverAlert, findAlerts, makeAlert, readSnapshot } from '../src/lib/alerts/wallAlerts.ts';
import { isSolanaAddress } from '../src/utils/addressUtils.ts';

const args = process.argv.slice(2);
const mint = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--png');
const send = args.includes('--send');
const pngPath = args.includes('--png') ? args[args.indexOf('--png') + 1] : undefined;

const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

