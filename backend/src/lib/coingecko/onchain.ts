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

