// Export computed results (tokens, pools, snapshots, reports, launch events) to a JSON bundle so the
// backend can run in read-only mode without a CoinGecko key. Contains no keys and no raw trades.
// Usage: bun scripts/export-bundle.ts [out=data/bundle.json]
import '../dotenv.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { prismaQuery } from '../src/lib/prisma.ts';
import { canonicalJson, sha256Hex } from '../src/lib/walls/snapshot.ts';

const out = process.argv[2] ?? new URL('../data/bundle.json', import.meta.url).pathname;
const [tokens, pools, snapshots, reports, launchEvents] = await Promise.all([
  prismaQuery.token.findMany(),
  prismaQuery.pool.findMany(),
  prismaQuery.snapshot.findMany(),
  prismaQuery.report.findMany(),
  // Only events CoinGecko checked and did not flag NSFW, so offline judges never see unchecked names.
  prismaQuery.launchEvent.findMany({ where: { nsfw: false }, orderBy: { at: 'desc' }, take: 500 }),
]);
// Only rows that still re-hash to their stored sha256 are exported (rows from before the 12-digit fix do not).
const verifies = (r: { payload: unknown; sha256: string }) => sha256Hex(canonicalJson(r.payload)) === r.sha256;

// Keep the bundle small: per token and method, the latest snapshot plus one at least 6 days older (the weekly
// report compares against it), and every snapshot a report cites.
const cited = new Set(reports.flatMap((r) => JSON.stringify(r.payload).match(/c[a-z0-9]{24}/g) ?? []));
const byKey = new Map<string, typeof snapshots>();
for (const s of [...snapshots].sort((a, b) => b.day.getTime() - a.day.getTime())) {
  const k = `${s.mint}:${s.method}`;
  byKey.set(k, [...(byKey.get(k) ?? []), s]);
}
const keep = new Set<string>();
for (const list of byKey.values()) {
  keep.add(list[0]!.id);
  const older = list.find((s) => s.day.getTime() <= list[0]!.day.getTime() - 6 * 86_400_000);
  if (older) keep.add(older.id);
}
const goodSnaps = snapshots.filter((s) => (keep.has(s.id) || cited.has(s.id)) && verifies(s));

// A few real current holders per curated token, with their full (short) trade histories, so the wallet check and the
// Blink show a real break-even offline. Short histories keep the bundle small.
// Underwater holders first (average buy above the latest snapshot price), as the API's "try a real holder" does.
const sampleWallets = await prismaQuery.$queryRaw<{ mint: string; wallet: string }[]>`
  WITH px AS (
    SELECT DISTINCT ON (mint) mint, (payload->'distribution'->>'price')::float AS price
    FROM "Snapshot" WHERE method = 'avg-v1' ORDER BY mint, day DESC
  )
  SELECT mint, wallet FROM (
    SELECT t.mint, t.wallet,
      ROW_NUMBER() OVER (
        PARTITION BY t.mint
        ORDER BY (SUM(CASE WHEN t.qty > 0 THEN t.qty * t."priceUsd" ELSE 0 END) / NULLIF(SUM(CASE WHEN t.qty > 0 THEN t.qty ELSE 0 END), 0) > MAX(px.price)) DESC,
          SUM(t.qty) DESC
      ) AS rk
    FROM "Trade" t JOIN "Token" k ON k.mint = t.mint JOIN px ON px.mint = t.mint
    WHERE k.curated AND NOT t.anomalous
    GROUP BY t.mint, t.wallet
    HAVING COUNT(*) <= 200 AND SUM(t.qty) > 0
  ) x WHERE rk <= 3`;
const trades = (
  await Promise.all(sampleWallets.map((s) => prismaQuery.trade.findMany({ where: { mint: s.mint, wallet: s.wallet } })))
).flat();
const goodReports = reports.filter(verifies);
for (const r of [...snapshots, ...reports].filter((r) => !verifies(r))) console.warn(`skipped ${r.id}: stored hash does not re-verify`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), tokens, pools, snapshots: goodSnaps, reports: goodReports, launchEvents, trades }));
console.log(`wrote ${out}: ${tokens.length} tokens, ${goodSnaps.length} snapshots, ${goodReports.length} reports, ${launchEvents.length} launch events, ${trades.length} sample-holder trades (${sampleWallets.length} wallets)`);
process.exit(0);
