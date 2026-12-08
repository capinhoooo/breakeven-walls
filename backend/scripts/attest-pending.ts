// Attest every full snapshot and weekly report that has no attestation yet (e.g. after funding the attester).
// Usage: bun scripts/attest-pending.ts
import '../dotenv.ts';
import { prismaQuery } from '../src/lib/prisma.ts';
import { attestSnapshot } from '../src/lib/walls/snapshot.ts';
import { attestReport } from '../src/lib/walls/report.ts';

const snaps = await prismaQuery.snapshot.findMany({ where: { method: 'avg-v1', attestation: null }, select: { id: true, mint: true } });
for (const s of snaps) {
  try {
    const r = await attestSnapshot(s.id);
    console.log(`snapshot ${s.id} ${s.mint} -> ${r.attestation} tx=${r.attestTx}`);
  } catch (e) {
    console.error(`snapshot ${s.id} failed:`, e instanceof Error ? e.message : e);
  }
}
const reports = await prismaQuery.report.findMany({ where: { attestation: null }, select: { week: true } });
for (const r of reports) {
  try {
    const a = await attestReport(r.week);
    console.log(`report ${r.week} -> ${a.attestation} tx=${a.attestTx}`);
  } catch (e) {
    console.error(`report ${r.week} failed:`, e instanceof Error ? e.message : e);
  }
}
process.exit(0);
