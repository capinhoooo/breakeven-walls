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

describe('toFill', () => {
  test('direction comes from token addresses, not kind', () => {
    const f = toFill(row({ kind: 'sell' }), MINT)!;
    expect(f.qty).toBe(100);
    expect(f.priceUsd).toBe(1.5);
  });
  test('sell uses from side', () => {
    const f = toFill(row({ from_token_address: MINT, to_token_address: SOL, from_token_amount: '40', price_from_in_usd: '2' }), MINT)!;
    expect(f.qty).toBe(-40);
    expect(f.priceUsd).toBe(2);
  });
  test('unrelated rows are skipped', () => {
    expect(toFill(row({ to_token_address: 'other' }), MINT)).toBeNull();
  });
});

describe('netFills', () => {
  test('multi-hop through the token cancels', () => {
    const ts = new Date();
    const out = netFills([
      { txHash: 't', wallet: 'w', qty: 100, priceUsd: 1, ts, block: 1, anomalous: false },
      { txHash: 't', wallet: 'w', qty: -100, priceUsd: 1, ts, block: 1, anomalous: false },
    ]);
    expect(out).toHaveLength(0);
  });
  test('partial net keeps value-weighted price', () => {
    const ts = new Date();
    const out = netFills([
      { txHash: 't', wallet: 'w', qty: 100, priceUsd: 2, ts, block: 1, anomalous: false },
      { txHash: 't', wallet: 'w', qty: -50, priceUsd: 2, ts, block: 1, anomalous: false },
    ]);
    expect(out[0]!.qty).toBe(50);
    expect(out[0]!.priceUsd).toBeCloseTo(2);
  });
});

describe('average cost positions', () => {
  test('sells remove cost proportionally; excess goes to untrackedSold', () => {
    const p = newPosition();
    const ts = new Date();
    applyTrade(p, { wallet: 'w', qty: 100, priceUsd: 1, ts });
    applyTrade(p, { wallet: 'w', qty: 100, priceUsd: 3, ts });
    expect(p.cost / p.qty).toBe(2);
    applyTrade(p, { wallet: 'w', qty: -50, priceUsd: 10, ts });
    expect(p.cost / p.qty).toBe(2);
    applyTrade(p, { wallet: 'w', qty: -200, priceUsd: 10, ts });
    expect(p.qty).toBe(0);
    expect(p.untrackedSold).toBe(50);
  });
  test('computePositions groups by wallet', () => {
    const ts = new Date();
    const m = computePositions([
      { wallet: 'a', qty: 10, priceUsd: 1, ts },
      { wallet: 'b', qty: 5, priceUsd: 2, ts },
    ]);
    expect(m.size).toBe(2);
  });
});

describe('buildDistribution', () => {
  test('finds an underwater wall above price and sums supply to clear', () => {
    const holders = [
      ...Array.from({ length: 50 }, (_, i) => ({ wallet: `p${i}`, balance: 10, basis: 0.5 + i * 0.001, firstBuyAt: null })),
      ...Array.from({ length: 50 }, (_, i) => ({ wallet: `u${i}`, balance: 20, basis: 2 + i * 0.001, firstBuyAt: null })),
    ];
    const d = buildDistribution(holders, 1, 1500);
    expect(d.underwater).toBe(1000);
    expect(d.inProfit).toBe(500);
    expect(d.walls[0]!.lo).toBeGreaterThan(1);
    expect(d.walls[0]!.pctFloat).toBeCloseTo((1000 / 1500) * 100, 0);
    expect(d.supplyToClear.at(-1)!.supply).toBe(1000);
  });
  test('unknown basis is reported, not bucketed', () => {
    const d = buildDistribution([{ wallet: 'x', balance: 10, basis: null, firstBuyAt: null }], 1, 10);
    expect(d.unknown).toBe(10);
    expect(d.buckets).toHaveLength(0);
  });
});

