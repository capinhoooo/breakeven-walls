// Usage: bun scripts/scan-holders.ts <mint> [poolAddress ...]
import '../dotenv.ts';
import { scanHolders } from '../src/lib/solana/holders.ts';
import { isValidSolanaAddress } from '../src/lib/solana/rpc.ts';
import { prismaQuery } from '../src/lib/prisma.ts';

const [mint, ...poolAddresses] = process.argv.slice(2);
if (!mint || !isValidSolanaAddress(mint)) {
  console.error('Usage: bun scripts/scan-holders.ts <mint> [poolAddress ...]');
  process.exit(1);
}

const isMissingTable = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && 'code' in e && (e as { code: unknown }).code === 'P2021';

let code = 0;
try {
  const token = await prismaQuery.token.findUnique({ where: { mint }, select: { developer: true } });
  const summary = await scanHolders(mint, { poolAddresses, developer: token?.developer ?? null });
  console.log(JSON.stringify(summary, null, 2));
} catch (e) {
  code = 1;
  if (isMissingTable(e)) console.error('Database tables are missing. Run `bun run db:push` once, then retry.');
  else console.error('Holder scan failed:', e instanceof Error ? e.message : e);
} finally {
  await prismaQuery.$disconnect();
}
process.exit(code);
