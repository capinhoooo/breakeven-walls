import { prismaQuery } from './src/lib/prisma.ts';
import { loadTrades } from './src/lib/walls/snapshot.ts';
import { backtestWalls } from './src/lib/walls/backtest.ts';
import { validationPasses } from './src/lib/walls/report.ts';
const snaps = await prismaQuery.$queryRaw<{ mint: string; symbol: string; v: any }[]>`select distinct on (s.mint) s.mint, t.symbol, s.payload->'validation' v from "Snapshot" s join "Token" t using (mint) where s.method='avg-v1' order by s.mint, s.day desc`;
const rows: any[] = [];
for (const s of snaps.filter((x) => validationPasses(x.v))) {
  const r = backtestWalls(await loadTrades(s.mint));
  const rate = (g: any) => (g.rejected + g.broken ? g.rejected / (g.rejected + g.broken) : NaN);
  console.log(String(s.symbol).padEnd(9), 'dec', r.decisions, 'wall rej/res', `${r.wall.rejected}/${r.wall.rejected + r.wall.broken}`, 'thin', `${r.thin.rejected}/${r.thin.rejected + r.thin.broken}`, 'rates', rate(r.wall).toFixed(2), rate(r.thin).toFixed(2), 'MH', (r.parts.num / r.parts.den).toFixed(2));
  rows.push({ s: s.symbol, r });
}
const mh = (rs: any[]) => rs.reduce((a, x) => a + x.r.parts.num, 0) / rs.reduce((a, x) => a + x.r.parts.den, 0);
let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const boots = Array.from({ length: 4000 }, () => mh(rows.map(() => rows[Math.floor(rnd() * rows.length)]))).filter(Number.isFinite).sort((a, b) => a - b);
const sum = (k: string, o: string) => rows.reduce((a, x) => a + x.r[k][o], 0);
for (const k of ['wall', 'thin']) console.log(k, 'resolved', sum(k, 'rejected') + sum(k, 'broken'), 'rejected', sum(k, 'rejected'), 'rate', (sum(k, 'rejected') / (sum(k, 'rejected') + sum(k, 'broken'))).toFixed(3), 'untouched', sum(k, 'untouched'));
console.log('POOLED MH', mh(rows).toFixed(3), 'CI', boots[100]!.toFixed(3), boots[3899]!.toFixed(3), 'tokens>1', rows.filter((x) => x.r.parts.num / x.r.parts.den > 1).length, '/', rows.filter((x) => x.r.parts.den > 0).length);
process.exit(0);
