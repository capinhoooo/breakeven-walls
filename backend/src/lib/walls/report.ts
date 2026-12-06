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

export const isoWeek = (d = new Date()): string => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(week).padStart(2, '0')}`;
};

const sum = (xs: MhParts[]): MhParts => xs.reduce((a, b) => ({ num: a.num + b.num, den: a.den + b.den }), { num: 0, den: 0 });
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

// Deterministic so the same inputs always produce the same report hash.
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

