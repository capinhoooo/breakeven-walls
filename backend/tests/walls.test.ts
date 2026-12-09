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

describe('hashing and report helpers', () => {
  test('canonical JSON ignores key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3] } })).toBe(canonicalJson({ a: { c: [3], d: 2 }, b: 1 }));
  });
  test('canonical JSON is stable when the DB trims float digits', () => {
    const a = canonicalJson({ x: 16150006.711205998, y: [NaN, 1e-16] });
    expect(a).toBe(canonicalJson({ x: 16150006.711206, y: [null, 1e-16] }));
    expect(canonicalJson(JSON.parse(a))).toBe(a);
  });
  test('ISO week', () => {
    expect(isoWeek(new Date('2026-12-08T00:00:00Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2027-01-01T00:00:00Z'))).toBe('2026-W53');
  });
  test('pooled MH is the ratio of summed parts', () => {
    const s = (num: number, den: number) => ({
      parts: { main: { num, den }, up25: { num: 1, den: 1 }, down20: { num: 1, den: 1 } },
      schedule: [], touches: 1, touchSells: 1, wallets: 1, ratio: num / den, ci: null, enough: true,
    });
    const r = pooledStudy([
      { mint: 'a', symbol: 'A', s: s(4, 2) as never },
      { mint: 'b', symbol: 'B', s: s(2, 2) as never },
    ]);
    expect(r.ratio).toBe(1.5);
  });
});

describe('address validation', () => {
  test('accepts base58 mints, rejects junk', () => {
    expect(isSolanaAddress(MINT)).toBe(true);
    expect(isSolanaAddress('0xabc')).toBe(false);
    expect(isSolanaAddress('../../etc/passwd')).toBe(false);
  });
});

describe('solana actions sign message', () => {
  test('text matches the spec createSignMessageText template', async () => {
    const { signMessageText } = await import('../src/routes/actionRoutes.ts');
    const d = { domain: 'api.example.com', address: MINT, statement: 'Hi', nonce: 'abc12345', issuedAt: '2026-12-08T00:00:00.000Z', chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' };
    expect(signMessageText(d)).toBe(
      `api.example.com wants you to sign a message with your account:\n${MINT}\n\nHi\n\nChain ID: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp\nNonce: abc12345\nIssued At: 2026-12-08T00:00:00.000Z`
    );
    expect(signMessageText({ ...d, chainId: undefined })).not.toContain('Chain ID');
  });
});

describe('live tape classification', () => {
  test('sells are classified against the seller basis', async () => {
    const { classify } = await import('../src/lib/walls/liveTape.ts');
    expect(classify(10, 1, null).kind).toBe('buy');
    expect(classify(-10, 1, null).kind).toBe('untracked_sell');
    expect(classify(-10, 1.04, 1).kind).toBe('breakeven_exit');
    expect(classify(-10, 0.9, 1).kind).toBe('loss_exit');
    expect(classify(-10, 1.2, 1).kind).toBe('profit_exit');
  });
});

describe('pooled study validation gate', () => {
  test('tokens that fail validation are excluded and listed', () => {
    const s = (num: number, den: number) => ({
      parts: { main: { num, den }, up25: { num: 1, den: 1 }, down20: { num: 1, den: 1 } },
      schedule: [], touches: 1, touchSells: 1, wallets: 1, ratio: num / den, ci: null, enough: true,
    });
    const r = pooledStudy([
      { mint: 'a', symbol: 'A', s: s(4, 2) as never, validation: { compared: 40, within2pct: 39 } },
      { mint: 'b', symbol: 'B', s: s(2, 2) as never, validation: { compared: 40, within2pct: 20 } },
    ]);
    expect(r.ratio).toBe(2);
    expect(r.excluded.map((e) => e.mint)).toEqual(['b']);
  });

  test('truncated histories are excluded even when they validate', () => {
    const s = (num: number, den: number) => ({
      parts: { main: { num, den }, up25: { num: 1, den: 1 }, down20: { num: 1, den: 1 } },
      schedule: [], touches: 1, touchSells: 1, wallets: 1, ratio: num / den, ci: null, enough: true,
    });
    const v = { compared: 40, within2pct: 40 };
    const r = pooledStudy([
      { mint: 'a', symbol: 'A', s: s(4, 2) as never, validation: v },
      { mint: 'c', symbol: 'C', s: s(9, 1) as never, validation: v, truncated: true },
    ]);
    expect(r.ratio).toBe(2);
    expect(r.excluded).toEqual([{ mint: 'c', symbol: 'C', reason: 'history truncated at the trade cap' }]);
  });
});

describe('personal card token', () => {
  test('binds mint, address and expiry', async () => {
    const { issueCardToken, verifyCardToken } = await import('../src/lib/cardToken.ts');
    const { exp, t } = issueCardToken(MINT, SOL);
    expect(verifyCardToken(MINT, SOL, exp, t)).toBe(true);
    expect(verifyCardToken(MINT, MINT, exp, t)).toBe(false);
    expect(verifyCardToken(MINT, SOL, exp + 1, t)).toBe(false);
    expect(verifyCardToken(MINT, SOL, Math.floor(Date.now() / 1000) - 1, t)).toBe(false);
  });
});

describe('wall backtest outcomes', () => {
  test('first touch then 24 h decide rejected, broken, stalled or untouched', async () => {
    const { outcomeAt } = await import('../src/lib/walls/backtest.ts');
    const bar = (high: number, close: number) => ({ high, close });
    // touches 1.0 at bar 2, then closes 5% under: rejected
    expect(outcomeAt([bar(0.9, 0.9), bar(0.95, 0.95), bar(1.0, 0.98), bar(0.96, 0.94)], 0, 1)).toBe('rejected');
    // touches and closes 3% above: broken
    expect(outcomeAt([bar(0.9, 0.9), bar(1.05, 1.04)], 0, 1)).toBe('broken');
    // touches and hovers: stalled
    expect(outcomeAt([bar(0.9, 0.9), bar(1.0, 0.99), bar(1.0, 1.0)], 0, 1)).toBe('stalled');
    // never reaches: untouched
    expect(outcomeAt([bar(0.9, 0.9), bar(0.95, 0.95)], 0, 1)).toBe('untouched');
  });
});

describe('cleanText', () => {
  test('strips bidi overrides, zero-width and control chars', async () => {
    const { cleanText } = await import('../src/utils/miscUtils.ts');
    expect(cleanText('‮CXN')).toBe('CXN');
    expect(cleanText('a​b\u0007c')).toBe('abc');
    expect(cleanText('  ⁦ ')).toBeNull();
    expect(cleanText(42)).toBeNull();
    expect(cleanText('x'.repeat(200), 10)).toHaveLength(10);
  });
});

describe('supply-weighted sell share', () => {
  test('share of held supply sold in the period price reaches break-even', async () => {
    const { measureStrength, PERIOD_MS } = await import('../src/lib/walls/strength.ts');
    const t0 = Date.UTC(2026, 0, 1);
    const at = (period: number) => new Date(t0 + period * PERIOD_MS + 60_000);
    // M only sells (never holds), so it sets the price without becoming a position.
    const trades = [
      { wallet: 'A', qty: 100, priceUsd: 1, ts: at(0) },
      { wallet: 'M', qty: -1, priceUsd: 1, ts: at(0) },
      { wallet: 'M', qty: -1, priceUsd: 0.8, ts: at(1) },
      { wallet: 'M', qty: -1, priceUsd: 0.8, ts: at(2) },
      { wallet: 'M', qty: -1, priceUsd: 0.8, ts: at(3) },
      { wallet: 'M', qty: -1, priceUsd: 1.05, ts: at(4) },
      { wallet: 'A', qty: -50, priceUsd: 1.05, ts: at(4) },
    ];
    const s = measureStrength(trades as never);
    expect(s.supplySold.touch).toBeCloseTo(0.5, 6);
    expect(s.supplySold.under).toBe(0);
    expect(s.supplySold.ci).toBeNull(); // too few periods for a CI
  });
});

describe('case files', () => {
  test('records a real wall touch with who sold during it', async () => {
    const { backtestWalls } = await import('../src/lib/walls/backtest.ts');
    const P = 4 * 3_600_000;
    const t0 = Date.UTC(2026, 0, 1);
    const at = (period: number) => new Date(t0 + period * P + 60_000);
    const trades: { wallet: string; qty: number; priceUsd: number; ts: Date }[] = [
      { wallet: 'A', qty: 100, priceUsd: 1, ts: at(0) },
      { wallet: 'B', qty: 100, priceUsd: 1, ts: at(0) },
    ];
    for (let k = 1; k < 60; k++) trades.push({ wallet: 'M', qty: -1, priceUsd: 0.8, ts: at(k) });
    trades.push({ wallet: 'M', qty: -1, priceUsd: 1.05, ts: at(60) }, { wallet: 'A', qty: -50, priceUsd: 1.05, ts: at(60) });
    for (let k = 61; k < 80; k++) trades.push({ wallet: 'M', qty: -1, priceUsd: 0.9, ts: at(k) });
    const r = backtestWalls(trades as never);
    expect(r.caseFiles.length).toBe(1);
    const c = r.caseFiles[0]!;
    expect(c.holders).toBe(2);
    expect(c.sellers).toBe(1);
    expect(c.tokensSold).toBe(50);
    expect(c.soldShare).toBeCloseTo(0.25, 6);
    expect(c.outcome).toBe('broken'); // the touch period closed at 1.05, over 3% above the wall
    expect(c.path.length).toBeGreaterThan(10);
  });
});

describe('keyless routing', () => {
  test('public on-chain paths go to GeckoTerminal; paid-only paths are refused before any call', async () => {
    const { routeFor } = await import('../src/lib/coingecko/client.ts');
    const r = routeFor('/onchain/networks/solana/pools/ABC/ohlcv/hour', 'aggregate=4', 'keyless', '');
    expect(r.url).toBe('https://api.geckoterminal.com/api/v2/networks/solana/pools/ABC/ohlcv/hour?aggregate=4');
    expect(r.headers).toEqual({});
    const d = routeFor('/onchain/networks/solana/tokens/ABC/info', '', 'demo', 'k');
    expect(d.url).toBe('https://api.coingecko.com/api/v3/onchain/networks/solana/tokens/ABC/info');
    expect(d.headers).toEqual({ 'x-cg-demo-api-key': 'k' });
    expect(() => routeFor('/onchain/networks/solana/tokens/ABC/trades/range', '', 'keyless', '')).toThrow(/paid CoinGecko plan/);
    expect(() => routeFor('/key', '', 'demo', 'k')).toThrow(/paid CoinGecko plan/);
  });
});

describe('wallsAbove', () => {
  const { wallsAbove } = require('../src/lib/walls/livePrice.ts');
  const walls = [
    { lo: 1, hi: 2 },
    { lo: 3, hi: 4 },
    { lo: 0.2, hi: 0.4 },
  ];
  test('drops walls price has passed, zero distance inside a wall, nearest first', () => {
    const out = wallsAbove(walls, 1.5);
    expect(out.map((w: { lo: number }) => w.lo)).toEqual([1, 3]);
    expect(out[0].distancePct).toBe(0);
    expect(out[1].distancePct).toBeCloseTo(100);
  });
});
