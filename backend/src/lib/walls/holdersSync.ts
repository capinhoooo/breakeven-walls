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

/** Published per token: our chain-derived holder count and float versus GeckoTerminal's holder count. */
export async function reconciliation(mint: string) {
  const token = await prismaQuery.token.findUnique({ where: { mint } });
  if (!token?.holdersAt) return null;
  const byClass = await prismaQuery.holder.groupBy({ by: ['class'], where: { mint }, _count: true });
  const amounts = await prismaQuery.holder.findMany({ where: { mint }, select: { class: true, amountRaw: true } });
  const sums: Record<string, bigint> = {};
  for (const a of amounts) sums[a.class] = (sums[a.class] ?? 0n) + BigInt(a.amountRaw);
  const total = Object.values(sums).reduce((s, v) => s + v, 0n);
  let geckoHolders: number | null = null;
  try {
    geckoHolders = (await tokenInfo(mint)).body.data.attributes.holders?.count ?? null;
  } catch {
    geckoHolders = null;
  }
  const dec = token.decimals ?? 0;
  const toUi = (v: bigint) => Number(v) / 10 ** dec;
  return {
    scannedAt: token.holdersAt.toISOString(),
    holders: token.holderCount,
    geckoTerminalHolders: geckoHolders,
    supply: token.supplyRaw ? toUi(BigInt(token.supplyRaw)) : null,
    float: token.floatRaw ? toUi(BigInt(token.floatRaw)) : null,
    balancesSumToSupply: token.supplyRaw ? total === BigInt(token.supplyRaw) : null,
    byClass: byClass.map((c) => ({ class: c.class, owners: c._count, amount: toUi(sums[c.class] ?? 0n) })),
  };
}
