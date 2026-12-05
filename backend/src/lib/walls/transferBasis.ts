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

