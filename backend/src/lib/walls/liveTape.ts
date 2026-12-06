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

const emptyStats = (): TapeStats => ({ since: new Date().toISOString(), buys: 0, sells: 0, breakevenExits: 0, breakevenExitQty: 0, trackedSells: 0 });

export function loadTape(mint: string, positions: Map<string, Position>): void {
  tapes.set(mint, { positions, recent: [], stats: emptyStats(), seen: new Set() });
}

export const tapeMints = (): string[] => [...tapes.keys()];

export function classify(qty: number, price: number, b: number | null): { kind: TapeKind; vsBasis: number | null } {
  if (qty > 0) return { kind: 'buy', vsBasis: null };
  if (b === null || !(b > 0)) return { kind: 'untracked_sell', vsBasis: null };
  const vs = price / b - 1;
  return { kind: Math.abs(vs) <= BREAKEVEN_BAND ? 'breakeven_exit' : vs < 0 ? 'loss_exit' : 'profit_exit', vsBasis: vs };
}

/** Applies one live trade; returns the event, or null for a duplicate or unknown mint. */
export function ingest(mint: string, t: { pool: string; tx: string; wallet: string; qty: number; priceUsd: number; volumeUsd: number | null; at: Date }): TapeEvent | null {
  const tape = tapes.get(mint);
  if (!tape) return null;
  const key = `${t.tx}:${t.wallet}:${t.pool}`;
  if (tape.seen.has(key)) return null;
  tape.seen.add(key);
  if (tape.seen.size > 20_000) tape.seen = new Set([...tape.seen].slice(-10_000));

  let pos = tape.positions.get(t.wallet);
  const before = pos ? basis(pos) : null;
  const { kind, vsBasis } = classify(t.qty, t.priceUsd, before);
  if (!pos) tape.positions.set(t.wallet, (pos = newPosition()));
  applyTrade(pos, { wallet: t.wallet, qty: t.qty, priceUsd: t.priceUsd, ts: t.at });

  const s = tape.stats;
  if (t.qty > 0) s.buys++;
  else {
    s.sells++;
    if (kind !== 'untracked_sell') s.trackedSells++;
    if (kind === 'breakeven_exit') {
      s.breakevenExits++;
      s.breakevenExitQty += -t.qty;
    }
  }
  const ev: TapeEvent = { mint, pool: t.pool, tx: t.tx, wallet: t.wallet, kind, qty: t.qty, priceUsd: t.priceUsd, volumeUsd: t.volumeUsd, basis: t.qty < 0 ? before : null, vsBasis, at: t.at.toISOString() };
  tape.recent.push(ev);
  if (tape.recent.length > RECENT) tape.recent.splice(0, tape.recent.length - RECENT);
  tapeBus.emit(mint, ev);
  return ev;
}

export function tapeSnapshot(mint: string): { recent: TapeEvent[]; stats: TapeStats } | null {
  const tape = tapes.get(mint);
  return tape ? { recent: [...tape.recent].reverse(), stats: { ...tape.stats } } : null;
}

export function clearTapes(): void {
  tapes.clear();
}
