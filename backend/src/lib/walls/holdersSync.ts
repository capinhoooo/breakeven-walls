import { prismaQuery } from '../prisma.ts';
import { scanHolders, type HolderScanSummary } from '../solana/holders.ts';
import { tokenInfo } from '../coingecko/onchain.ts';

const MAX_AGE_MS = 20 * 3600_000;

/** Full holder set from chain (getProgramAccounts) unless a recent scan exists. Never throws. */
export async function refreshHolders(mint: string, force = false): Promise<HolderScanSummary | null> {
  const token = await prismaQuery.token.findUnique({ where: { mint } });
  if (!token) return null;
  if (!force && token.holdersAt && Date.now() - token.holdersAt.getTime() < MAX_AGE_MS) return null;
  const pools = await prismaQuery.pool.findMany({ where: { mint }, select: { address: true } });
  try {
    const t0 = Date.now();
    const summary = await scanHolders(mint, { poolAddresses: pools.map((p) => p.address), developer: token.developer });
    console.log(`[Holders] ${mint} holders=${summary.holderCount} sumMatchesSupply=${summary.sumMatchesSupply} in ${Date.now() - t0}ms`);
    return summary;
  } catch (err) {
    // Large tokens can exceed public RPC limits; snapshots then fall back to trade-implied balances.
    console.error(`[Holders] ${mint} scan failed:`, err instanceof Error ? err.message : err);
    return null;
  }
}

