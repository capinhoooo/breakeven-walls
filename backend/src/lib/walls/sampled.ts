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

