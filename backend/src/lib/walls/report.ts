import { prismaQuery } from '../prisma.ts';
import { canonicalJson, sha256Hex } from './snapshot.ts';
import { mhRatio, type MhParts, type StrengthResult } from './strength.ts';
import type { Distribution } from './buckets.ts';
import { publishAttestation } from '../solana/attest.ts';

// Weekly "Walls Report" (TECH_RESEARCH 6.5, DEEP_RESEARCH 8.1 #1, #6, #7, #9).
// Issue content is generated only from stored snapshots; nothing is typed by hand.

interface FullPayload {
  mint: string;
  distribution: Distribution;
  strength: StrengthResult;
  tradeRange: { count: number };
  validation?: { compared: number; within2pct: number; netWithin2pct?: number } | null;
  wallTest?: WallTest;
}

