// Load a bundle written by export-bundle.ts. Upserts by primary key, so it is safe to re-run.
// Usage: bun scripts/import-bundle.ts [in=data/bundle.json]
import '../dotenv.ts';
import { readFileSync } from 'node:fs';
import { prismaQuery } from '../src/lib/prisma.ts';
import { canonicalJson, sha256Hex } from '../src/lib/walls/snapshot.ts';

type Row = Record<string, unknown>;
const file = process.argv[2] ?? new URL('../data/bundle.json', import.meta.url).pathname;
const b = JSON.parse(readFileSync(file, 'utf8')) as { version: number; tokens: Row[]; pools: Row[]; snapshots: Row[]; reports: Row[]; launchEvents: Row[]; trades?: Row[] };
if (b.version !== 1) throw new Error(`Unsupported bundle version ${b.version}`);

// Refuse tampered rows: every snapshot and report must still hash to its stored sha256.
for (const s of [...b.snapshots, ...b.reports]) {
  if (sha256Hex(canonicalJson(s.payload)) !== s.sha256) throw new Error(`Hash mismatch in bundle row ${String(s.id)}`);
}

for (const t of b.tokens) await prismaQuery.token.upsert({ where: { mint: t.mint as string }, create: t as never, update: t as never });
for (const p of b.pools) await prismaQuery.pool.upsert({ where: { address: p.address as string }, create: p as never, update: p as never });
for (const s of b.snapshots) await prismaQuery.snapshot.upsert({ where: { id: s.id as string }, create: s as never, update: s as never });
for (const r of b.reports) await prismaQuery.report.upsert({ where: { id: r.id as string }, create: r as never, update: r as never });
await prismaQuery.launchEvent.createMany({ data: b.launchEvents as never, skipDuplicates: true });
// Sample holders' trades (older bundles have none). Chunked to stay under Postgres's bind-parameter limit.
const trades = b.trades ?? [];
for (let i = 0; i < trades.length; i += 2000) await prismaQuery.trade.createMany({ data: trades.slice(i, i + 2000) as never, skipDuplicates: true });
console.log(`imported ${b.tokens.length} tokens, ${b.snapshots.length} snapshots, ${b.reports.length} reports, ${trades.length} sample trades (hashes verified)`);
process.exit(0);
