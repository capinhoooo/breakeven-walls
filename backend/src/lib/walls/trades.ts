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

