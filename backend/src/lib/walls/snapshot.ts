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

