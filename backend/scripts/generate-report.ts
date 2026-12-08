// Build (and attest, when ATTESTER_SECRET_KEY is set) the current week's report now.
import '../dotenv.ts';
import { attestReport, buildWeeklyReport } from '../src/lib/walls/report.ts';

const r = await buildWeeklyReport();
console.log(JSON.stringify((r.payload as { summary: string[] }).summary, null, 2));
const a = await attestReport(r.week);
console.log(`week=${r.week} sha256=${r.sha256} attestation=${a.attestation ?? 'none (no attester key)'}`);
process.exit(0);
