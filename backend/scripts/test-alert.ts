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

if (!mint || !isSolanaAddress(mint)) fail('Usage: bun scripts/test-alert.ts <mint> [--send] [--png <path>]');

const token = (await prismaQuery.token.findUnique({ where: { mint: mint! }, select: { mint: true, symbol: true, name: true } })) ?? fail('Unknown mint');
const snap = (await latestSnapshot(token.mint, 'avg-v1')) ?? fail('No avg-v1 snapshot for this mint');
const view = readSnapshot(snap.payload) ?? fail('Malformed snapshot payload');
const price = (await tokenPrices([token.mint])).get(token.mint) ?? fail('No live price from GeckoTerminal');

console.log(`snapshot ${snap.id} (${snap.day.toISOString().slice(0, 10)}), live price ${price}`);
for (const w of view.walls) {
  const state = price > w.hi ? 'broken' : price < w.lo ? `${(((w.lo - price) / price) * 100).toFixed(2)}% above price` : 'price inside';
  console.log(`  wall ${w.lo.toPrecision(4)} to ${w.hi.toPrecision(4)}  ${w.pctFloat.toFixed(2)}% float  ${state}${w.pctFloat < ALERT_MIN_WALL_PCT ? '  (below alert size)' : ''}`);
}

let alerts = findAlerts(view, price, snap.id);
if (!alerts.length) {
  const nearest = view.walls.filter((w) => w.pctFloat >= ALERT_MIN_WALL_PCT && w.lo > price).sort((a, b) => a.lo - b.lo)[0];
  console.log('\nNo alert condition met.');
  if (!nearest || send) process.exit(0);
  console.log('Preview for the nearest qualifying wall:');
  alerts = [makeAlert('wall_approach', nearest, price, snap.id)];
}

const alert = alerts[0]!;
const caption = alertCaption(token, alert, view.pressure);
console.log(`\nkind=${alert.kind} key=${alert.key} caption=${visibleLength(caption)}/${MAX_CAPTION} chars\n`);
console.log(caption);

const png = await renderCard(snap.payload, token);
console.log(`\ncard PNG ${png.byteLength} bytes, signature ${png.subarray(1, 4).toString()}`);
if (pngPath) await writeFile(pngPath, png);

if (send) {
  const id = await deliverAlert(token, snap, alert, view.pressure);
  console.log(id === null ? 'Already sent in the last 24 h, skipped.' : `Sent, message_id ${id}`);
}
process.exit(0);
