// One daily snapshot pass now: incremental trades, rebuilt snapshot and attestation for every fully backfilled token.
// Usage: bun scripts/snapshot-daily.ts
import '../dotenv.ts';
import { runDaily } from '../src/workers/snapshotWorker.ts';

await runDaily();
process.exit(0);
