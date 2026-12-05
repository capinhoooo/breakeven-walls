import { createHash } from 'node:crypto';
import { prismaQuery } from '../prisma.ts';
import { tokenPrice, topTraders } from '../coingecko/onchain.ts';
import { buildDistribution, type Distribution, type HolderBasis } from './buckets.ts';
import { computePositions, type TradeLite } from './positions.ts';
import { measureStrength, PERIOD_MS, type SupplySold } from './strength.ts';
import { buildSampled } from './sampled.ts';
import { publishAttestation } from '../solana/attest.ts';
import { reconciliation, refreshHolders } from './holdersSync.ts';
import { assignTransferBasis } from './transferBasis.ts';
import { checkCompleteness } from './completeness.ts';
import { backtestWalls } from './backtest.ts';

export interface Source {
  path: string;
  sha256: string;
  fetchedAt: string;
}

export const sha256Hex = (s: string): string => createHash('sha256').update(s).digest('hex');

// Hashes must survive a DB round trip: jsonb reorders keys, and the Prisma pg path drops digits past
// ~15 significant figures (16150006.711205998 came back as 16150006.711206, 2026-12-08). So keys are
// sorted and numbers are fixed at 12 significant digits before hashing and storing.
const SIG_DIGITS = 12;
export const canonicalJson = (v: unknown): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? JSON.stringify(Number(v.toPrecision(SIG_DIGITS))) : 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
    .join(',')}}`;
};

