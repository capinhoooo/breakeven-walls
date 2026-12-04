import { getAddressDecoder, type Address, type Base58EncodedBytes } from '@solana/kit';
import { prismaQuery } from '../prisma.ts';
import { classifyOwners, type OwnerClass } from './exclusions.ts';
import { decodeBase64, getMintInfo, isValidSolanaAddress, mainnetRpc, TOKEN_2022_PROGRAM, withRpcRetry } from './rpc.ts';

export type HolderScanSummary = {
  supplyRaw: string;
  decimals: number;
  holderCount: number;
  floatRaw: string;
  excludedByClass: Record<string, { owners: number; amountRaw: string }>;
  sumMatchesSupply: boolean;
  tokenProgram: string;
};

const TOKEN_ACCOUNT_LEN = 165n;
// base58 of the single byte [2] (Token-2022 AccountType::Account).
const ACCOUNT_TYPE_ACCOUNT_B58 = '3' as Base58EncodedBytes;
// owner (32 bytes at offset 32) + amount (u64 LE at offset 64)
const SLICE = { offset: 32, length: 40 };
const INSERT_CHUNK = 5_000;
const OUT_OF_FLOAT: ReadonlySet<OwnerClass> = new Set(['pool', 'curve', 'burn']);

