import { address, isOffCurveAddress, type Address } from '@solana/kit';
import { mainnetRpc, withRpcRetry } from './rpc.ts';

export type OwnerClass = 'holder' | 'pool' | 'curve' | 'burn' | 'dev' | 'program';
export type OwnerLabel = { class: OwnerClass; program?: string };

type Entry = { label: string; class: OwnerClass };

export const SYSTEM_PROGRAM = '11111111111111111111111111111111';
export const INCINERATOR = '1nc1nerator11111111111111111111111111111111';

// Shared, data-less authority PDAs that own every vault of a program (DEEP_RESEARCH 1.2, derived and matched).
export const AUTHORITY_PDAS: ReadonlyMap<string, Entry> = new Map([
  ['5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1', { label: 'raydium-amm-v4', class: 'pool' }],
  ['GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL', { label: 'raydium-cpmm', class: 'pool' }],
  ['WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh', { label: 'raydium-launchlab', class: 'curve' }],
  ['HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC', { label: 'meteora-damm-v2', class: 'pool' }],
  ['FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM', { label: 'meteora-dbc', class: 'curve' }],
  ['FSUXyUKbTJ4A5Ccz5M6Uo4J2myc3RsDKTPU9vZwyeXru', { label: 'meteora-dlmm-pro', class: 'pool' }],
  [INCINERATOR, { label: 'incinerator', class: 'burn' }],
]);

// Programs whose own accounts (pool state, curve PDA, vault) own the token vaults.
export const OWNER_PROGRAMS: ReadonlyMap<string, Entry> = new Map([
  ['pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA', { label: 'pumpswap', class: 'pool' }],
  ['6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P', { label: 'pump-curve', class: 'curve' }],
  ['LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', { label: 'meteora-dlmm', class: 'pool' }],
  ['CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', { label: 'raydium-clmm', class: 'pool' }],
  ['whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', { label: 'orca-whirlpool', class: 'pool' }],
  ['Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB', { label: 'meteora-damm-v1', class: 'pool' }],
  ['24Uqj9JCLxUeoC3hGfh5W3s9FM9uCHDS2SG3LYwBpyTi', { label: 'meteora-vault', class: 'pool' }],
  // Escrows: supply stays in float but basis is unknown.
  ['vaU6kP7iNEGkbmPkLmZfGwiGxd4Mob24QQCie5R9kd2', { label: 'meteora-alpha-vault', class: 'program' }],
  ['presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj', { label: 'meteora-presale', class: 'program' }],
  ['FEESngU3neckdwib9X3KWqdL7Mjmqk9XNp3uh5JbP4KP', { label: 'meteora-stake2earn', class: 'program' }],
]);

// Program IDs whose vaults sit under an authority PDA above; kept for the methodology page.
export const AUTHORITY_PROGRAMS: Readonly<Record<string, string>> = {
  'raydium-amm-v4': '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
  'raydium-cpmm': 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
  'raydium-launchlab': 'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj',
  'meteora-damm-v2': 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG',
  'meteora-dbc': 'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN',
  'meteora-dlmm-pro': 'dPro1D5wiqnGMH8vMDG23jh35btTHoWdyqXjqkqxe8n',
};

