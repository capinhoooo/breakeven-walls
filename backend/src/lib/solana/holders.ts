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

const addressDecoder = getAddressDecoder();

/**
 * Sums every token account balance of `mint` by owner (zero balances dropped).
 * Token-2022 needs two scans: plain 165-byte accounts have no AccountType byte,
 * while accounts with extensions (ATAs carry ImmutableOwner) are longer and tagged at offset 165.
 */
export async function fetchOwnerBalances(
  mint: Address,
  tokenProgram: Address,
): Promise<{ balances: Map<string, bigint>; accounts: number }> {
  const mintFilter = { memcmp: { offset: 0n, bytes: mint as unknown as Base58EncodedBytes, encoding: 'base58' as const } };
  const filterSets =
    tokenProgram === TOKEN_2022_PROGRAM
      ? [
          [mintFilter, { dataSize: TOKEN_ACCOUNT_LEN }],
          [mintFilter, { memcmp: { offset: TOKEN_ACCOUNT_LEN, bytes: ACCOUNT_TYPE_ACCOUNT_B58, encoding: 'base58' as const } }],
        ]
      : [[mintFilter, { dataSize: TOKEN_ACCOUNT_LEN }]];

  const balances = new Map<string, bigint>();
  let accounts = 0;
  for (const filters of filterSets) {
    const res = await withRpcRetry('getProgramAccounts', () =>
      mainnetRpc
        .getProgramAccounts(tokenProgram, { encoding: 'base64', dataSlice: SLICE, filters, commitment: 'confirmed' })
        .send(),
    );
    accounts += res.length;
    for (const { account } of res) {
      const raw = decodeBase64(account.data[0]);
      if (raw.length !== SLICE.length) throw new Error(`Unexpected token account slice length ${raw.length}`);
      const amount = new DataView(raw.buffer, raw.byteOffset).getBigUint64(32, true);
      if (amount === 0n) continue;
      const owner = addressDecoder.decode(raw.subarray(0, 32));
      balances.set(owner, (balances.get(owner) ?? 0n) + amount);
    }
  }
  return { balances, accounts };
}

