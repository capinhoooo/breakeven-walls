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

/** Net fills per (tx, wallet) so multi-hop routes through the token cancel out. */
export function netFills(fills: Fill[]): Fill[] {
  const map = new Map<string, Fill & { usd: number }>();
  for (const f of fills) {
    const k = `${f.txHash}:${f.wallet}`;
    const cur = map.get(k);
    if (!cur) map.set(k, { ...f, usd: f.qty * f.priceUsd });
    else {
      cur.qty += f.qty;
      cur.usd += f.qty * f.priceUsd;
      cur.anomalous ||= f.anomalous;
    }
  }
  const out: Fill[] = [];
  for (const f of map.values()) {
    if (f.qty === 0) continue;
    // Net price is the USD value per net token; fall back when legs nearly cancel.
    const p = f.usd / f.qty;
    const priceUsd = p > 0 && Number.isFinite(p) ? p : f.priceUsd;
    if (Math.abs(f.qty) * priceUsd < DUST_USD) continue;
    out.push({ txHash: f.txHash, wallet: f.wallet, qty: f.qty, priceUsd, ts: f.ts, block: f.block, anomalous: f.anomalous });
  }
  return out;
}

const SLICE = DAY;
const CONCURRENCY = 12;
const PAGES_BEFORE_SPLIT = 4;
const MAX_SPLIT = 8;
const MIN_SPLIT_SEC = 300;

const isTimeout = (err: unknown): boolean =>
  (err instanceof CoinGeckoError && (err.status === 408 || err.status >= 500)) ||
  (err instanceof Error && (err.name === 'TimeoutError' || /timed out/i.test(err.message)));

/**
 * Fetch every trade in [fromSec, toSec] (<= 30 days), deduped by trade id.
 * Cursor paging is sequential (~1 s per page, measured 2026-12-08) and launch days are dense,
 * so ranges are split adaptively: after the first page (newest first) we estimate how many pages
 * remain from the time span it covered, and split the rest into parallel sub-ranges.
 * Sub-ranges overlap by one second at the split point; the id set dedupes it.
 * A transaction has one block time, so netting per (tx, wallet) is unaffected.
 */
/** Thrown when an on-demand backfill spends its call budget; checked before every page, not per window. */
export class BudgetExceeded extends Error {
  constructor() {
    super('Call budget reached');
  }
}
export type CallBudget = { left: number };

