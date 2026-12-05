import { topHolders, topTraders, tokenInfo, tokenPools, tokenPrice } from '../coingecko/onchain.ts';
import { CoinGeckoError } from '../coingecko/client.ts';
import { classifyOwners } from '../solana/exclusions.ts';
import { buildDistribution, type HolderBasis, type Distribution } from './buckets.ts';
import type { Source } from './snapshot.ts';

// Top-wallet sample for any mint (TECH_RESEARCH 3.7). Basis here is CoinGecko's
// average_buy_price_usd, verified 2026-12-08 to be the all-buys VWAP (ignores sells), so the UI
// must label it "average buy price", not cost basis.

// Out of float: pool vaults, bonding curves, burn. Classified from chain (owner program, PDA), plus
// the "LP" label CoinGecko puts on pools (seen live on CATE). Null PnL alone is not a pool signal:
// a live check on 2026-12-08 found real wallets with null PnL, so those stay in as unknown basis.
const OUT_OF_FLOAT = new Set(['pool', 'curve', 'burn']);

export interface SampledResult {
  distribution: Distribution;
  supplyEstimate: number | null;
  excluded: { address: string; label: string | null; class: string; amount: number }[];
  sources: Source[];
}

export async function buildSampled(mint: string, floatOverride?: number | null): Promise<SampledResult> {
  // top_traders 404s for some large tokens (BONK, 2026-12-09); holders alone still give a usable sample.
  const [h, t, info, price] = await Promise.all([
    topHolders(mint),
    topTraders(mint).catch((err) => {
      if (err instanceof CoinGeckoError && err.status === 404) return null;
      throw err;
    }),
    tokenInfo(mint),
    tokenPrice(mint),
  ]);
  if (price.body === null) throw new Error('No price for this token');

  // Tokens minutes past graduation have no holder index yet: return an empty sample, the page then offers a full rebuild.
  const holders = h.body?.data?.attributes?.holders ?? [];
  const traders = t?.body.data.attributes.traders ?? [];
  const pools = await tokenPools(mint, 1);
  const poolSet = new Set(pools.body.data.map((p) => p.attributes.address));
  const developer = info.body.data.attributes.developer_address;
  const labels = await classifyOwners([...holders.map((x) => x.address), ...traders.map((x) => x.address)], { poolAddresses: poolSet, developer });
  const excluded = holders
    .filter((x) => x.label === 'LP' || OUT_OF_FLOAT.has(labels.get(x.address)?.class ?? 'holder'))
    .map((x) => ({ address: x.address, label: x.label, class: labels.get(x.address)?.class ?? 'pool', amount: Number(x.amount) }));
  const excludedSet = new Set(excluded.map((x) => x.address));

  // Supply from any holder row: amount / share.
  const ref = holders.find((x) => Number(x.percentage) > 0);
  const supplyEstimate = ref ? Number(ref.amount) / (Number(ref.percentage) / 100) : null;
  const excludedAmount = excluded.reduce((s, x) => s + x.amount, 0);
  const float = floatOverride ?? (supplyEstimate !== null ? supplyEstimate - excludedAmount : 0);

  const rows = new Map<string, HolderBasis>();
  for (const x of holders) {
    if (excludedSet.has(x.address)) continue;
    const basis = x.average_buy_price_usd !== null ? Number(x.average_buy_price_usd) : null;
    rows.set(x.address, { wallet: x.address, balance: Number(x.amount), basis: basis && basis > 0 ? basis : null, firstBuyAt: null });
  }
  for (const x of traders) {
    if (rows.has(x.address) || excludedSet.has(x.address) || !x.token_balance) continue;
    const bal = Number(x.token_balance);
    if (!(bal > 0)) continue;
    const basis = x.average_buy_price_usd !== null ? Number(x.average_buy_price_usd) : null;
    rows.set(x.address, { wallet: x.address, balance: bal, basis: basis && basis > 0 ? basis : null, firstBuyAt: null });
  }

  const sources: Source[] = [h, ...(t ? [t] : []), info, price, pools].map((r) => ({ path: r.path, sha256: r.sha256, fetchedAt: r.fetchedAt.toISOString() }));
  return {
    distribution: buildDistribution([...rows.values()], price.body, float),
    supplyEstimate,
    excluded,
    sources,
  };
}
