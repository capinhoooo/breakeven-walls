import { describe, expect, test } from 'bun:test';

process.env.DATABASE_URL ??= 'postgresql://test@localhost/test';
process.env.JWT_SECRET ??= 'test-secret-not-for-production-0123456789abcdef';
process.env.COINGECKO_API_KEY ??= 'test';

const { toFill, netFills } = await import('../src/lib/walls/trades.ts');
const { applyTrade, computePositions, newPosition } = await import('../src/lib/walls/positions.ts');
const { buildDistribution } = await import('../src/lib/walls/buckets.ts');
const { canonicalJson } = await import('../src/lib/walls/snapshot.ts');
const { isoWeek, pooledStudy } = await import('../src/lib/walls/report.ts');
const { isSolanaAddress } = await import('../src/utils/addressUtils.ts');

const MINT = 'HLXa8TgMpY2Q3FCHDRHuYteAgF12H2aeSeweSr72pump';
const SOL = 'So11111111111111111111111111111111111111112';

const row = (over: Record<string, unknown>) =>
  ({
    id: 'x',
    attributes: {
      pool_address: 'p', pool_dex: 'pumpswap', block_number: 1, tx_hash: 'tx1', tx_from_address: 'w1',
      from_token_amount: '1', to_token_amount: '100', price_from_in_usd: '150', price_to_in_usd: '1.5',
      block_timestamp: '2026-12-01T00:00:00Z', kind: 'sell', volume_in_usd: '150',
      from_token_address: SOL, to_token_address: MINT, is_anomalous: false, ...over,
    },
  }) as never;

