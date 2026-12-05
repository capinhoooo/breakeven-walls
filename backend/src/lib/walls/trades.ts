import { cleanText } from '../../utils/miscUtils.ts';
import { prismaQuery } from '../prisma.ts';
import { tokenTradesRange, tokenPools, tokenInfo, type TradeRow } from '../coingecko/onchain.ts';
import { CoinGeckoError, getKeyUsage } from '../coingecko/client.ts';
import { CREDIT_FLOOR, MAX_TRADES_PER_TOKEN } from '../../config/main-config.ts';

const DAY = 86_400;
const WINDOW = 30 * DAY; // API max window
const DUST_USD = 0.5;
const INSERT_CHUNK = 2_000;

export interface Fill {
  txHash: string;
  wallet: string;
  qty: number; // > 0 buy, < 0 sell
  priceUsd: number;
  ts: Date;
  block: number;
  anomalous: boolean;
}

/**
 * Direction comes from token addresses, never `kind` (kind is pool-relative).
 * Buy: mint is the to-token. Sell: mint is the from-token. Otherwise the row is irrelevant.
 */
export function toFill(row: TradeRow, mint: string): Fill | null {
  const a = row.attributes;
  let qty: number;
  let price: number;
  if (a.to_token_address === mint) {
    qty = Number(a.to_token_amount);
    price = Number(a.price_to_in_usd);
  } else if (a.from_token_address === mint) {
    qty = -Number(a.from_token_amount);
    price = Number(a.price_from_in_usd);
  } else return null;
  if (!Number.isFinite(qty) || !Number.isFinite(price) || qty === 0 || price <= 0) return null;
  return {
    txHash: a.tx_hash,
    wallet: a.tx_from_address,
    qty,
    priceUsd: price,
    ts: new Date(a.block_timestamp),
    block: a.block_number,
    anomalous: a.is_anomalous,
  };
}

