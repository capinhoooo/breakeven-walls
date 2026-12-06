import { EventEmitter } from 'node:events';
import { applyTrade, basis, newPosition, type Position } from './positions.ts';

// Live trades matched against each wallet's reconstructed basis. In memory only: the REST backfill
// stays the source of truth because G2 messages are per pool leg, not netted per transaction.

/** Sell within this distance of the seller's break-even counts as a break-even exit. */
export const BREAKEVEN_BAND = 0.05;
const RECENT = 200;

export type TapeKind = 'buy' | 'breakeven_exit' | 'loss_exit' | 'profit_exit' | 'untracked_sell';

export interface TapeEvent {
  mint: string;
  pool: string;
  tx: string;
  wallet: string;
  kind: TapeKind;
  qty: number;
  priceUsd: number;
  volumeUsd: number | null;
  /** Seller's break-even before this trade; null for buys and unknown wallets. */
  basis: number | null;
  /** priceUsd / basis - 1. */
  vsBasis: number | null;
  at: string;
}

export interface TapeStats {
  since: string;
  buys: number;
  sells: number;
  breakevenExits: number;
  breakevenExitQty: number;
  trackedSells: number;
}

interface MintTape {
  positions: Map<string, Position>;
  recent: TapeEvent[];
  stats: TapeStats;
  seen: Set<string>;
}

const tapes = new Map<string, MintTape>();
export const tapeBus = new EventEmitter().setMaxListeners(0);

