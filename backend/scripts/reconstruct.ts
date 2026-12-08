// Run a full reconstruction for one mint now: backfill, holder scan, snapshot, attestation.
// Usage: bun scripts/reconstruct.ts <mint>
import '../dotenv.ts';
import { prismaQuery } from '../src/lib/prisma.ts';
import { backfillToken, syncTokenMeta } from '../src/lib/walls/trades.ts';
import { attestSnapshot, buildFullSnapshot } from '../src/lib/walls/snapshot.ts';
import { isSolanaAddress } from '../src/utils/addressUtils.ts';

const mint = process.argv[2];
if (!isSolanaAddress(mint)) {
  console.error('Usage: bun scripts/reconstruct.ts <mint>');
  process.exit(1);
}
await prismaQuery.token.upsert({ where: { mint }, create: { mint }, update: {} });
await syncTokenMeta(mint);
let t = Date.now();
const res = await backfillToken(mint);
console.log(`backfill ${res.state} windows=${res.windows} calls=${res.calls} trades=${res.trades} ${(Date.now() - t) / 1000}s ${res.error ?? ''}`);
if (res.state !== 'done' && res.state !== 'capped') process.exit(1);
t = Date.now();
const snap = await buildFullSnapshot(mint);
const p = snap.payload as Record<string, any>;
console.log(`snapshot ${snap.id} ${(Date.now() - t) / 1000}s balanceSource=${p.balanceSource} coverage=${snap.coverage.toFixed(3)} sha256=${snap.sha256}`);
console.log('walls', JSON.stringify(p.distribution.walls.slice(0, 4).map((w: any) => ({ pct: +w.pctFloat.toFixed(2), dist: +w.distancePct.toFixed(1), wallets: w.wallets }))));
console.log('strength', JSON.stringify({ enough: p.strength.enough, ratio: p.strength.ratio, ci: p.strength.ci, reason: p.strength.reason }));
console.log('validation', JSON.stringify({ compared: p.validation.compared, within2pct: p.validation.within2pct }));
console.log('reconciliation', JSON.stringify(p.reconciliation));
const a = await attestSnapshot(snap.id);
console.log(`attestation ${a.attestation ?? 'none (no ATTESTER_SECRET_KEY)'}`);
process.exit(0);
