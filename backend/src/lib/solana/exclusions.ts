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

