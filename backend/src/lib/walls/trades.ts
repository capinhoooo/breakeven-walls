import { cleanText } from '../../utils/miscUtils.ts';
import { prismaQuery } from '../prisma.ts';
import { tokenTradesRange, tokenPools, tokenInfo, type TradeRow } from '../coingecko/onchain.ts';
import { CoinGeckoError, getKeyUsage } from '../coingecko/client.ts';
import { CREDIT_FLOOR, MAX_TRADES_PER_TOKEN } from '../../config/main-config.ts';

const DAY = 86_400;
const WINDOW = 30 * DAY; // API max window
const DUST_USD = 0.5;
const INSERT_CHUNK = 2_000;

export interface Fill {
  txHash: string;
  wallet: string;
  qty: number; // > 0 buy, < 0 sell
  priceUsd: number;
  ts: Date;
  block: number;
  anomalous: boolean;
}

/**
 * Direction comes from token addresses, never `kind` (kind is pool-relative).
 * Buy: mint is the to-token. Sell: mint is the from-token. Otherwise the row is irrelevant.
 */
export function toFill(row: TradeRow, mint: string): Fill | null {
  const a = row.attributes;
  let qty: number;
  let price: number;
  if (a.to_token_address === mint) {
    qty = Number(a.to_token_amount);
    price = Number(a.price_to_in_usd);
  } else if (a.from_token_address === mint) {
    qty = -Number(a.from_token_amount);
    price = Number(a.price_from_in_usd);
  } else return null;
  if (!Number.isFinite(qty) || !Number.isFinite(price) || qty === 0 || price <= 0) return null;
  return {
    txHash: a.tx_hash,
    wallet: a.tx_from_address,
    qty,
    priceUsd: price,
    ts: new Date(a.block_timestamp),
    block: a.block_number,
    anomalous: a.is_anomalous,
  };
}

/** Net fills per (tx, wallet) so multi-hop routes through the token cancel out. */
export function netFills(fills: Fill[]): Fill[] {
  const map = new Map<string, Fill & { usd: number }>();
  for (const f of fills) {
    const k = `${f.txHash}:${f.wallet}`;
    const cur = map.get(k);
    if (!cur) map.set(k, { ...f, usd: f.qty * f.priceUsd });
    else {
      cur.qty += f.qty;
      cur.usd += f.qty * f.priceUsd;
      cur.anomalous ||= f.anomalous;
    }
  }
  const out: Fill[] = [];
  for (const f of map.values()) {
    if (f.qty === 0) continue;
    // Net price is the USD value per net token; fall back when legs nearly cancel.
    const p = f.usd / f.qty;
    const priceUsd = p > 0 && Number.isFinite(p) ? p : f.priceUsd;
    if (Math.abs(f.qty) * priceUsd < DUST_USD) continue;
    out.push({ txHash: f.txHash, wallet: f.wallet, qty: f.qty, priceUsd, ts: f.ts, block: f.block, anomalous: f.anomalous });
  }
  return out;
}

const SLICE = DAY;
const CONCURRENCY = 12;
const PAGES_BEFORE_SPLIT = 4;
const MAX_SPLIT = 8;
const MIN_SPLIT_SEC = 300;

const isTimeout = (err: unknown): boolean =>
  (err instanceof CoinGeckoError && (err.status === 408 || err.status >= 500)) ||
  (err instanceof Error && (err.name === 'TimeoutError' || /timed out/i.test(err.message)));

/**
 * Fetch every trade in [fromSec, toSec] (<= 30 days), deduped by trade id.
 * Cursor paging is sequential (~1 s per page, measured 2026-12-08) and launch days are dense,
 * so ranges are split adaptively: after the first page (newest first) we estimate how many pages
 * remain from the time span it covered, and split the rest into parallel sub-ranges.
 * Sub-ranges overlap by one second at the split point; the id set dedupes it.
 * A transaction has one block time, so netting per (tx, wallet) is unaffected.
 */
/** Thrown when an on-demand backfill spends its call budget; checked before every page, not per window. */
export class BudgetExceeded extends Error {
  constructor() {
    super('Call budget reached');
  }
}
export type CallBudget = { left: number };

export async function fetchWindow(mint: string, fromSec: number, toSec: number, budget?: CallBudget): Promise<{ fills: Fill[]; calls: number }> {
  const seen = new Set<string>();
  const fills: Fill[] = [];
  type Task = { from: number; to: number; cursor: string | null; pages: number };
  const queue: Task[] = [];
  for (let s = fromSec; s <= toSec; s += SLICE) queue.push({ from: s, to: Math.min(s + SLICE - 1, toSec), cursor: null, pages: 0 });
  let calls = 0;
  let splits = 0;
  let active = 0;

  const runTask = async (t: Task) => {
    let body: Awaited<ReturnType<typeof tokenTradesRange>>['body'];
    if (budget && budget.left-- <= 0) throw new BudgetExceeded();
    try {
      // Wide windows get 2 attempts, then split; a narrow window gets the full retry ladder.
      ({ body } = await tokenTradesRange(mint, t.from, t.to, t.cursor, t.to - t.from > MIN_SPLIT_SEC ? 2 : undefined));
    } catch (err) {
      // Upstream timeouts on heavy windows: re-query the window as two halves (seen ids dedupe overlap).
      if (!isTimeout(err) || t.to - t.from <= MIN_SPLIT_SEC) throw err;
      const mid = Math.floor((t.from + t.to) / 2);
      queue.push({ from: t.from, to: mid, cursor: null, pages: 0 }, { from: mid + 1, to: t.to, cursor: null, pages: 0 });
      splits++;
      return;
    }
    calls++;
    let oldest = Infinity;
    for (const row of body.data) {
      const ts = Date.parse(row.attributes.block_timestamp) / 1000;
      if (ts < oldest) oldest = ts;
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      const f = toFill(row, mint);
      if (f) fills.push(f);
    }
    const next = body.meta?.next_cursor ?? null;
    if (!next) return;
    oldest = Math.floor(oldest);
    const covered = Math.max(1, t.to - oldest);
    const remainingPages = (oldest - t.from) / covered;
    if (t.pages === 0 && remainingPages > PAGES_BEFORE_SPLIT && oldest - t.from > 60) {
      const k = Math.min(MAX_SPLIT, Math.ceil(remainingPages / PAGES_BEFORE_SPLIT));
      const step = Math.ceil((oldest - t.from + 1) / k);
      for (let a = t.from; a <= oldest; a += step) queue.push({ from: a, to: Math.min(a + step - 1, oldest), cursor: null, pages: 0 });
      // Split points can cut through one second; the last one ends at `oldest` inclusive.
      return;
    }
    queue.push({ ...t, cursor: next, pages: t.pages + 1 });
  };

  await new Promise<void>((resolve, reject) => {
    const pump = () => {
      if (!queue.length && active === 0) return resolve();
      while (active < CONCURRENCY && queue.length) {
        const t = queue.shift()!;
        active++;
        runTask(t)
          .then(() => {
            active--;
            pump();
          })
          .catch(reject);
      }
    };
    pump();
  });
  if (splits) console.log(JSON.stringify({ msg: 'trades window split after timeouts', mint, splits }));
  return { fills: netFills(fills), calls };
}

/** Token metadata and pools from CoinGecko; sets firstPoolAt, the backfill start. */
export async function syncTokenMeta(mint: string): Promise<void> {
  const [{ body: info }, ...poolPages] = await Promise.all([tokenInfo(mint), tokenPools(mint, 1), tokenPools(mint, 2)]);
  const a = info.data.attributes;
  const pools = poolPages.flatMap((p) => p.body.data);
  const dated = pools
    .filter((p) => p.attributes.pool_created_at)
    .sort((x, y) => Date.parse(x.attributes.pool_created_at!) - Date.parse(y.attributes.pool_created_at!));
  const first = dated[0];

  await prismaQuery.token.upsert({
    where: { mint },
    create: { mint },
    update: {},
  });
  await prismaQuery.token.update({
    where: { mint },
    data: {
      symbol: cleanText(a.symbol, 32),
      name: cleanText(a.name),
      decimals: a.decimals,
      imageUrl: a.image_url,
      developer: a.developer_address,
      launchpad: first?.relationships.dex.data.id ?? null,
      firstPoolAt: first ? new Date(first.attributes.pool_created_at!) : null,
    },
  });
  for (const p of pools) {
    const data = {
      mint,
      dex: p.relationships.dex.data.id,
      name: p.attributes.name,
      createdAt: p.attributes.pool_created_at ? new Date(p.attributes.pool_created_at) : null,
      reserveUsd: p.attributes.reserve_in_usd ? Number(p.attributes.reserve_in_usd) : null,
    };
    await prismaQuery.pool.upsert({ where: { address: p.attributes.address }, create: { address: p.attributes.address, ...data }, update: data });
  }
}

/**
 * The token's own pump.fun bonding curve is not in its pool list (verified on CATE 2026-12-08:
 * curve trades exist with pool_dex "pump-fun" before the first listed pool). Step back in 7-day
 * windows until one is empty. 30-day probes before a token existed returned HTTP 408 repeatedly.
 */
const PROBE = 7 * DAY;
async function findFirstTradeWindow(mint: string, firstPoolSec: number): Promise<number> {
  let start = firstPoolSec;
  for (let i = 0; i < 26; i++) {
    try {
      const { body } = await tokenTradesRange(mint, start - PROBE, start - 1, null, 2);
      if (!body.data.length) return start;
    } catch (err) {
      // A window too heavy to answer in time certainly has trades: keep stepping back.
      if (!isTimeout(err)) throw err;
    }
    start -= PROBE;
  }
  return start;
}

export type BackfillResult = { state: 'done' | 'capped' | 'paused' | 'failed'; windows: number; calls: number; trades: number; error?: string };

/**
 * Walk 30-day windows from firstPoolAt (or the last checkpoint) to now.
 * Checkpoints after each window so a crash or credit pause resumes cleanly.
 */
export async function backfillToken(mint: string, opts: { maxCalls?: number } = {}): Promise<BackfillResult> {
  // The pre-queue estimate can undershoot (busy launch month, quiet today), so on-demand jobs carry a hard budget.
  const budget: CallBudget | undefined = opts.maxCalls !== undefined ? { left: opts.maxCalls } : undefined;
  let windows = 0;
  let calls = 0;
  let inserted = 0;
  try {
    await prismaQuery.token.update({ where: { mint }, data: { backfillState: 'running', backfillError: null } });
    let token = await prismaQuery.token.findUniqueOrThrow({ where: { mint } });
    if (!token.firstPoolAt) {
      await syncTokenMeta(mint);
      token = await prismaQuery.token.findUniqueOrThrow({ where: { mint } });
    }
    if (!token.firstPoolAt) throw new Error('No pools found for this token');

    const nowSec = Math.floor(Date.now() / 1000) - 120; // `to` may not exceed server time
    let from = token.backfilledTo
      ? Math.floor(token.backfilledTo.getTime() / 1000)
      : await findFirstTradeWindow(mint, Math.floor(token.firstPoolAt.getTime() / 1000));
    calls += 1;
    let total = token.tradeCount;

    while (from <= nowSec) {
      const usage = await getKeyUsage();
      if (usage.api_key_remaining < CREDIT_FLOOR) {
        await prismaQuery.token.update({ where: { mint }, data: { backfillState: 'queued', backfillError: 'Paused at credit floor' } });
        return { state: 'paused', windows, calls, trades: inserted };
      }
      const to = Math.min(from + WINDOW - 1, nowSec);
      const { fills, calls: c } = await fetchWindow(mint, from, to, budget);
      calls += c + 1;
      windows++;
      // Postgres caps one statement at 65,535 bind parameters; 2,000 rows x 8 columns stays well under.
      for (let i = 0; i < fills.length; i += INSERT_CHUNK) {
        const res = await prismaQuery.trade.createMany({
          data: fills.slice(i, i + INSERT_CHUNK).map((f) => ({ mint, ...f })),
          skipDuplicates: true,
        });
        inserted += res.count;
        total += res.count;
      }
      const checkpoint = new Date((to + 1) * 1000);
      await prismaQuery.token.update({ where: { mint }, data: { backfilledTo: checkpoint, tradeCount: total } });
      from = to + 1;

      // Capped means history is missing: only when windows remain. An incremental run that reached now is complete
      // however large the token is (re-capping complete tokens dropped 6 from the study on 2026-12-10).
      if (total >= MAX_TRADES_PER_TOKEN && from <= nowSec) {
        await prismaQuery.token.update({ where: { mint }, data: { backfillState: 'capped' } });
        return { state: 'capped', windows, calls, trades: inserted };
      }
    }
    await prismaQuery.token.update({ where: { mint }, data: { backfillState: 'done' } });
    return { state: 'done', windows, calls, trades: inserted };
  } catch (err) {
    if (err instanceof BudgetExceeded) {
      await prismaQuery.token.update({ where: { mint }, data: { backfillState: 'capped', backfillError: err.message } }).catch(() => undefined);
      return { state: 'capped', windows, calls: calls + (opts.maxCalls ?? 0), trades: inserted, error: err.message };
    }
    const message = err instanceof Error ? err.message : String(err);
    await prismaQuery.token
      .update({ where: { mint }, data: { backfillState: 'failed', backfillError: message.slice(0, 500) } })
      .catch(() => undefined);
    return { state: 'failed', windows, calls, trades: inserted, error: message };
  }
}

/** Rough lifetime-trade and credit estimate from 24h pool activity, shown before queuing a reconstruction. */
export async function estimateBackfill(mint: string): Promise<{ ageDays: number; estTrades: number; estCredits: number } | null> {
  const { body } = await tokenPools(mint, 1);
  const pools = body.data;
  if (!pools.length) return null;
  const created = pools.map((p) => p.attributes.pool_created_at).filter(Boolean).map((s) => Date.parse(s!));
  const ageDays = Math.max(1, (Date.now() - Math.min(...created)) / (DAY * 1000));
  const tx24 = pools.reduce((s, p) => s + (p.attributes.transactions.h24?.buys ?? 0) + (p.attributes.transactions.h24?.sells ?? 0), 0);
  // Early days are usually busier than today; 1.5x is a deliberate overestimate.
  const estTrades = Math.round(tx24 * ageDays * 1.5);
  const windowsN = Math.ceil(ageDays / 30);
  return { ageDays: Math.round(ageDays), estTrades, estCredits: Math.ceil(estTrades / 300) + windowsN * 2 };
}
