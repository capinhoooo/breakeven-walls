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

