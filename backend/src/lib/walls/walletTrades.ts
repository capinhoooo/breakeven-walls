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

async function tokenStartSec(mint: string): Promise<number | null> {
  const t = await prismaQuery.token.findUnique({ where: { mint }, select: { firstPoolAt: true } });
  if (t?.firstPoolAt) return Math.floor(t.firstPoolAt.getTime() / 1000) - PRE_POOL;
  const { body } = await tokenPools(mint, 1);
  const dates = body.data.map((p) => Date.parse(p.attributes.pool_created_at ?? '')).filter(Number.isFinite);
  return dates.length ? Math.floor(Math.min(...dates) / 1000) - PRE_POOL : null;
}

export async function walletTokenPosition(
  wallet: string,
  mint: string
): Promise<{ position: Position | null; trades: number; calls: number; truncated: boolean }> {
  const start = await tokenStartSec(mint);
  if (start === null) return { position: null, trades: 0, calls: 0, truncated: false };
  const now = Math.floor(Date.now() / 1000) - 120;
  const fills: Fill[] = [];
  let calls = 0;
  for (let to = now, n = 0; to > start && n < MAX_WINDOWS; to -= WINDOW, n++) {
    const from = Math.max(start, to - WINDOW + 1);
    let cursor: string | null = null;
    do {
      if (!spend()) return { position: null, trades: 0, calls, truncated: true };
      const res: Awaited<ReturnType<typeof walletTrades>> = await walletTrades(wallet, mint, from, to, cursor);
      calls++;
      for (const row of res.body.data) {
        const f = toFill(row, mint);
        // Rows come from this wallet's history even when a router signed the tx.
        if (f && !f.anomalous) fills.push({ ...f, wallet });
      }
      cursor = res.body.meta?.next_cursor ?? null;
      if (cursor && calls >= MAX_CALLS) return { position: null, trades: 0, calls, truncated: true };
    } while (cursor);
  }
  const net = netFills(fills).sort((a, b) => a.ts.getTime() - b.ts.getTime());
  return { position: net.length ? computePositions(net).get(wallet) ?? null : null, trades: net.length, calls, truncated: false };
}
