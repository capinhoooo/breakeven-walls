import { cgGet } from '../coingecko/client.ts';
import type { Position, TradeLite } from './positions.ts';

// Tokens that arrived by transfer have no trade basis. For the largest such holders, read their
// incoming transfers of this token (CoinGecko wallet transfers, Solana since 2026-12-01) and assign:
//   - the sender's average cost when the sender is a wallet we reconstructed (wallet splits), else
//   - the market price at receipt, from our own trade tape.
// Docs: https://docs.coingecko.com/reference/wallet-token-transfers (Analyst+, window <= 30 days, cursor paging).

const WINDOW = 30 * 86_400;
const MAX_WALLETS = 40;
const MAX_WINDOWS = 8;
// Exchange and airdrop wallets can have millions of inflows; we only need enough to cover the unknown balance.
const MAX_PAGES_PER_WALLET = 10;

interface TransferRow {
  attributes: { amount: string | null; amount_raw: string; decimals: number; block_timestamp: string; from_address: string; to_address: string };
}

type TransferPage = { data: TransferRow[]; meta?: { next_cursor: string | null } };

export interface TransferBasis {
  wallet: string;
  qty: number;
  basis: number;
  inherited: number; // qty priced from a tracked sender's basis
  market: number; // qty priced at market on receipt
}

/** Last trade price at or before `t` (trades sorted by time). */
export function priceAt(trades: TradeLite[], t: number): number | null {
  let lo = 0;
  let hi = trades.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (trades[mid]!.ts.getTime() <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans >= 0 ? trades[ans]!.priceUsd : trades.length ? trades[0]!.priceUsd : null;
}

const rowAmount = (r: TransferRow): number => {
  const a = r.attributes;
  return a.amount !== null ? Number(a.amount) : Number(a.amount_raw) / 10 ** a.decimals;
};

async function incomingTransfers(wallet: string, mint: string, fromSec: number, toSec: number, need: number): Promise<{ rows: TransferRow[]; calls: number }> {
  const rows: TransferRow[] = [];
  let calls = 0;
  let covered = 0;
  // Newest windows first: the unknown part of a balance is most likely the most recent inflow.
  for (let to = toSec, n = 0; to > fromSec && n < MAX_WINDOWS && covered < need && calls < MAX_PAGES_PER_WALLET; to -= WINDOW, n++) {
    const from = Math.max(fromSec, to - WINDOW + 1);
    let cursor: string | null = null;
    do {
      const res: { body: TransferPage } = await cgGet<TransferPage>(
        `/onchain/networks/solana/wallets/${wallet}/transfers`,
        { token: mint, direction: 'in', from, to, per_page: 300, cursor: cursor ?? undefined }
      );
      calls++;
      rows.push(...res.body.data);
      for (const r of res.body.data) covered += rowAmount(r) || 0;
      cursor = res.body.meta?.next_cursor ?? null;
    } while (cursor && covered < need && calls < MAX_PAGES_PER_WALLET);
  }
  return { rows, calls };
}

export async function assignTransferBasis(
  mint: string,
  unknown: { wallet: string; qty: number }[],
  positions: Map<string, Position>,
  trades: TradeLite[],
  sinceSec: number
): Promise<{ results: TransferBasis[]; calls: number; wallets: number }> {
  const nowSec = Math.floor(Date.now() / 1000) - 120;
  const targets = [...unknown].sort((a, b) => b.qty - a.qty).slice(0, MAX_WALLETS);
  let calls = 0;
  const results = await Promise.all(
    targets.map(async ({ wallet, qty }) => {
      try {
        const { rows, calls: c } = await incomingTransfers(wallet, mint, sinceSec, nowSec, qty);
        calls += c;
        rows.sort((a, b) => Date.parse(b.attributes.block_timestamp) - Date.parse(a.attributes.block_timestamp));
        let left = qty;
        let usd = 0;
        let inherited = 0;
        let market = 0;
        for (const r of rows) {
          if (left <= 0) break;
          const a = r.attributes;
          const amt = rowAmount(r);
          if (!(amt > 0)) continue;
          const take = Math.min(left, amt);
          const sender = positions.get(a.from_address);
          const senderBasis = sender && sender.qty > 0 ? sender.cost / sender.qty : null;
          const px = senderBasis ?? priceAt(trades, Date.parse(a.block_timestamp));
          if (px === null) continue;
          usd += take * px;
          if (senderBasis !== null) inherited += take;
          else market += take;
          left -= take;
        }
        const assigned = inherited + market;
        return assigned > 0 ? { wallet, qty: assigned, basis: usd / assigned, inherited, market } : null;
      } catch (err) {
        console.warn(`[TransferBasis] ${wallet} skipped:`, err instanceof Error ? err.message : err);
        return null;
      }
    })
  );
  return { results: results.filter((r): r is TransferBasis => r !== null), calls, wallets: targets.length };
}
