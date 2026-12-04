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

/** Full holder scan for one mint: RPC fetch, classification, Holder rows, Token reconciliation fields. */
export async function scanHolders(
  mint: string,
  opts: { poolAddresses: string[]; developer?: string | null },
): Promise<HolderScanSummary> {
  if (!isValidSolanaAddress(mint)) throw new Error(`Invalid mint address: ${mint}`);
  const badPool = opts.poolAddresses.find((p) => !isValidSolanaAddress(p));
  if (badPool) throw new Error(`Invalid pool address: ${badPool}`);
  if (opts.developer && !isValidSolanaAddress(opts.developer)) throw new Error(`Invalid developer address: ${opts.developer}`);

  const t0 = performance.now();
  const info = await getMintInfo(mint);
  const { balances, accounts } = await fetchOwnerBalances(mint as Address, info.tokenProgram);
  const tFetch = performance.now();

  const labels = await classifyOwners([...balances.keys()], {
    poolAddresses: new Set(opts.poolAddresses),
    developer: opts.developer ?? null,
  });
  const tClassify = performance.now();

  let total = 0n;
  let outOfFloat = 0n;
  let holderCount = 0;
  const byClass: Record<string, { owners: number; amount: bigint }> = {};
  const rows: { mint: string; owner: string; amountRaw: string; class: OwnerClass; program: string | null }[] = [];

  for (const [owner, amount] of balances) {
    const label = labels.get(owner);
    if (!label) throw new Error(`Owner ${owner} was not classified`);
    total += amount;
    if (OUT_OF_FLOAT.has(label.class)) outOfFloat += amount;
    if (label.class === 'holder' || label.class === 'dev') holderCount++;
    if (label.class !== 'holder') {
      const c = (byClass[label.class] ??= { owners: 0, amount: 0n });
      c.owners++;
      c.amount += amount;
    }
    rows.push({ mint, owner, amountRaw: amount.toString(), class: label.class, program: label.program ?? null });
  }

  const floatRaw = (total - outOfFloat).toString();
  const holdersAt = new Date();

  // Replaces this mint's derived rows atomically so readers never see a half-written set.
  await prismaQuery.$transaction(
    async (tx) => {
      await tx.holder.deleteMany({ where: { mint } });
      for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
        await tx.holder.createMany({ data: rows.slice(i, i + INSERT_CHUNK) });
      }
      const fields = { decimals: info.decimals, supplyRaw: info.supplyRaw, holderCount, floatRaw, holdersAt };
      await tx.token.upsert({ where: { mint }, create: { mint, ...fields }, update: fields });
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  const tWrite = performance.now();

  const summary: HolderScanSummary = {
    supplyRaw: info.supplyRaw,
    decimals: info.decimals,
    holderCount,
    floatRaw,
    excludedByClass: Object.fromEntries(
      Object.entries(byClass).map(([k, v]) => [k, { owners: v.owners, amountRaw: v.amount.toString() }]),
    ),
    // Supply is read before the scan, so a mint or burn in between can cause a small mismatch.
    sumMatchesSupply: total.toString() === info.supplyRaw,
    tokenProgram: info.tokenProgram,
  };

  console.log(
    JSON.stringify({
      msg: 'holder scan',
      mint,
      accounts,
      owners: balances.size,
      fetchMs: Math.round(tFetch - t0),
      classifyMs: Math.round(tClassify - tFetch),
      writeMs: Math.round(tWrite - tClassify),
      sumMatchesSupply: summary.sumMatchesSupply,
    }),
  );
  return summary;
}
