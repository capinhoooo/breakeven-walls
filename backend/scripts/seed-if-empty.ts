// Deploy boot step: a fresh database gets the recorded bundle (tokens, snapshots, reports); anything else is left alone.
// Usage: bun scripts/seed-if-empty.ts
import '../dotenv.ts';
import { prismaQuery } from '../src/lib/prisma.ts';

const tokens = await prismaQuery.token.count();
if (tokens > 0) {
  console.log(`[seed] database has ${tokens} tokens, skipping bundle import`);
  process.exit(0);
}
console.log('[seed] empty database, importing data/bundle.json');
const run = Bun.spawnSync(['bun', 'scripts/import-bundle.ts'], { stdout: 'inherit', stderr: 'inherit' });
process.exit(run.exitCode ?? 1);
