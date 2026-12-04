import { cgGet, type CgResponse } from './client.ts';
import { API_TIER } from '../../config/main-config.ts';

// Typed wrappers for the onchain endpoints Break-Even Walls uses. Shapes follow the examples on
// https://docs.coingecko.com/reference/<endpoint>. TTLs follow each page's cache time or longer.
const NET = 'solana';

type Str = string | null;

export interface TradeRow {
  id: string;
  attributes: {
    pool_address: string;
    pool_dex: string;
    block_number: number;
    tx_hash: string;
    tx_from_address: string;
    from_token_amount: string;
    to_token_amount: string;
    price_from_in_usd: string;
    price_to_in_usd: string;
    block_timestamp: string;
    kind: string;
    volume_in_usd: string;
    from_token_address: string;
    to_token_address: string;
    is_anomalous: boolean;
  };
}

export interface TradesPage {
  data: TradeRow[];
  meta?: { next_cursor: string | null };
}

// Docs: /reference/token-trades-contract-address-range. Max 30-day window, both ends inclusive, per_page <= 300.
// attempts: the caller splits a slow window instead of waiting through the full retry ladder.
export const tokenTradesRange = (mint: string, fromSec: number, toSec: number, cursor?: string | null, attempts?: number) =>
  cgGet<TradesPage>(
    `/onchain/networks/${NET}/tokens/${mint}/trades/range`,
    { from: fromSec, to: toSec, per_page: 300, include_anomalous: true, cursor: cursor ?? undefined },
    0,
    { attempts }
  );

export interface TokenInfo {
  data: {
    attributes: {
      address: string;
      name: string;
      symbol: string;
      decimals: number;
      image_url: Str;
      /** Docs changelog 2026-10-20: flags NSFW names or symbols. */
      is_nsfw?: boolean;
      coingecko_coin_id: Str;
      gt_score: number | null;
      categories: string[];
      holders: {
        count: number | null;
        distribution_percentage: Record<string, string> | null;
        last_updated: Str;
      } | null;
      mint_authority: Str;
      freeze_authority: Str;
      developer_address: Str;
      developer_holding_percentage: Str;
      launchpad_details: {
        graduation_percentage: number | null;
        completed: boolean | null;
        completed_at: Str;
        migrated_destination_pool_address: Str;
      } | null;
    };
  };
}

export const tokenInfo = (mint: string) => cgGet<TokenInfo>(`/onchain/networks/${NET}/tokens/${mint}/info`, {}, 3600);

export interface PoolRow {
  id: string;
  attributes: {
    address: string;
    name: string;
    pool_created_at: Str;
    base_token_price_usd: Str;
    quote_token_price_usd: Str;
    reserve_in_usd: Str;
    volume_usd: Record<string, Str>;
    transactions: Record<string, { buys: number; sells: number; buyers: number; sellers: number; unique_traders?: number }>;
  };
  relationships: {
    base_token: { data: { id: string } };
    quote_token: { data: { id: string } };
    dex: { data: { id: string } };
  };
}

// Docs: /reference/top-pools-contract-address. 20 per page.
export const tokenPools = (mint: string, page = 1) =>
  cgGet<{ data: PoolRow[] }>(
    `/onchain/networks/${NET}/tokens/${mint}/pools`,
    { page, include_inactive_source: true, sort: 'h24_volume_usd_liquidity_desc' },
    1800
  );

export interface TopHolder {
  rank: number;
  address: string;
  label: Str;
  amount: string;
  percentage: string;
  value: Str;
  average_buy_price_usd: Str;
  total_buy_count: number | null;
  total_sell_count: number | null;
  unrealized_pnl_usd: Str;
  realized_pnl_usd: Str;
}

// Default is 10 rows; Solana max is 40.
export const topHolders = (mint: string) =>
  cgGet<{ data: { attributes: { last_updated_at: string; holders: TopHolder[] } } }>(
    `/onchain/networks/${NET}/tokens/${mint}/top_holders`,
    { holders: 40, include_pnl_details: true },
    600
  );

export interface TopTrader {
  address: string;
  name: Str;
  label: Str;
  type: Str;
  realized_pnl_usd: Str;
  unrealized_pnl_usd: Str;
  token_balance: Str;
  average_buy_price_usd: Str;
  average_sell_price_usd: Str;
  total_buy_count: number | null;
  total_sell_count: number | null;
  total_buy_token_amount: Str;
  total_sell_token_amount: Str;
  total_buy_usd: Str;
  total_sell_usd: Str;
}

// Default is 10 rows; max 50. Beta, tokens created after 2023-09-01 only.
export const topTraders = (mint: string, sort: 'token_balance_desc' | 'total_buy_usd_desc' = 'token_balance_desc') =>
  cgGet<{ data: { attributes: { traders: TopTrader[] } } }>(
    `/onchain/networks/${NET}/tokens/${mint}/top_traders`,
    { traders: 50, sort, include_address_label: true },
    600
  );

export const holdersChart = (mint: string, days: '7' | '30' | 'max' = 'max') =>
  cgGet<{ data: { attributes: { token_holders_list: [string, number][] } } }>(
    `/onchain/networks/${NET}/tokens/${mint}/holders_chart`,
    { days },
    3600
  );

export type OhlcvRow = [number, number, number, number, number, number];

// Docs: /reference/pool-ohlcv-contract-address. limit <= 1000, page backward with before_timestamp.
export const poolOhlcv = (
  pool: string,
  timeframe: 'day' | 'hour' | 'minute',
  opts: { aggregate?: number; beforeTimestamp?: number; limit?: number; token?: string } = {}
) =>
  cgGet<{ data: { attributes: { ohlcv_list: OhlcvRow[] } } }>(
    `/onchain/networks/${NET}/pools/${pool}/ohlcv/${timeframe}`,
    {
      aggregate: opts.aggregate ?? 1,
      before_timestamp: opts.beforeTimestamp,
      limit: opts.limit ?? 1000,
      token: opts.token,
      currency: 'usd',
    },
    timeframe === 'day' ? 3600 : 300
  );

// Docs: /reference/token-ohlcv-token-address (Analyst+). CoinGecko picks the token's most liquid pool at request
// time, so the chart follows migrations instead of a pool we stored when the token was first synced.
export const tokenOhlcv = (mint: string, timeframe: 'day' | 'hour', opts: { aggregate?: number; limit?: number } = {}) =>
  cgGet<{ data: { attributes: { ohlcv_list: OhlcvRow[] } } }>(
    `/onchain/networks/${NET}/tokens/${mint}/ohlcv/${timeframe}`,
    { aggregate: opts.aggregate ?? 1, limit: opts.limit ?? 1000, currency: 'usd' },
    timeframe === 'day' ? 3600 : 300
  );

export const tokenPrice = async (mint: string): Promise<CgResponse<number | null>> => {
  const res = await cgGet<{ data: { attributes: { token_prices: Record<string, Str> } } }>(
    `/onchain/simple/networks/${NET}/token_price/${mint}`,
    { include_24hr_price_change: true, include_total_reserve_in_usd: true },
    60
  );
  const raw = res.body.data.attributes.token_prices[mint];
  return { ...res, body: raw ? Number(raw) : null };
};

// Docs: /reference/onchain-simple-price. Max 100 addresses per call on paid plans; Demo and keyless take 30 (more returns an empty map).
const PRICE_BATCH = API_TIER === 'pro' ? 100 : 30;

/** Live (uncached) USD prices; mints GeckoTerminal does not know are absent from the map. */
export async function tokenPrices(mints: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < mints.length; i += PRICE_BATCH) {
    const chunk = mints.slice(i, i + PRICE_BATCH);
    const res = await cgGet<{ data: { attributes: { token_prices: Record<string, Str> } } }>(
      `/onchain/simple/networks/${NET}/token_price/${chunk.join(',')}`,
      {},
      0
    );
    const prices = res.body.data?.attributes?.token_prices ?? {};
    for (const mint of chunk) {
      const p = Number(prices[mint]);
      if (prices[mint] && Number.isFinite(p) && p > 0) out.set(mint, p);
    }
  }
  return out;
}

export interface WalletTokenStat {
  network: string;
  address: string;
  symbol: string;
  realized_pnl_usd: Str;
  unrealized_pnl_usd: Str;
  average_buy_price_usd: Str;
  average_sell_price_usd: Str;
  total_buy_count: number;
  total_sell_count: number;
  total_buy_token_amount: Str;
  total_sell_token_amount: Str;
  total_buy_usd: Str;
  total_sell_usd: Str;
}

// Docs: /reference/wallet-pnl. networks is required; per_page <= 300.
export const walletPnl = (address: string, page = 1) =>
  cgGet<{ data: { attributes: { token_stats: WalletTokenStat[] } } }>(
    `/onchain/wallets/${address}/pnl`,
    { networks: NET, page, per_page: 300 },
    300
  );

// Docs: /reference/wallet-trades (Analyst+, Solana since 2026-12-01). from/to together, window <= 30 days, per_page <= 300.
export const walletTrades = (wallet: string, mint: string, fromSec: number, toSec: number, cursor?: string | null) =>
  cgGet<TradesPage>(`/onchain/networks/${NET}/wallets/${wallet}/trades`, {
    token: mint,
    from: fromSec,
    to: toSec,
    per_page: 300,
    include_anomalous: true,
    cursor: cursor ?? undefined,
  }, 3600);
