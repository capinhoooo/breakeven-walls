import { prismaQuery } from '../prisma.ts';
import { tokenPools, walletTrades } from '../coingecko/onchain.ts';
import { netFills, toFill, type Fill } from './trades.ts';
import { computePositions, type Position } from './positions.ts';

// A wallet's own trades in one token, from Trades by Wallet Address. Gives a true moving-average
// basis (sells included) for tokens we have not reconstructed.

const WINDOW = 30 * 86_400;
const MAX_WINDOWS = 13;
// Bots page for dozens of calls; a partial history would give a wrong basis, so callers fall back instead.
const MAX_CALLS = 30;
// Global ceiling on wallet-trades calls per UTC day, whoever asks.
const DAILY_CALLS = 3_000;
let budgetDay = '';
let budgetUsed = 0;
const spend = (): boolean => {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== budgetDay) {
    budgetDay = day;
    budgetUsed = 0;
  }
  return ++budgetUsed <= DAILY_CALLS;
};
// pump.fun curves trade before the first listed pool appears.
const PRE_POOL = 7 * 86_400;

