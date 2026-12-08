import { LIVE_TAPE_MAX_MSGS_PER_DAY, LIVE_TAPE_MINTS } from '../config/main-config.ts';
import { CoinGeckoStream, type CgStreamMessage } from '../lib/coingecko/ws.ts';
import { prismaQuery } from '../lib/prisma.ts';
import { tokenPools } from '../lib/coingecko/onchain.ts';
import { computePositions } from '../lib/walls/positions.ts';
import { clearTapes, ingest, loadTape } from '../lib/walls/liveTape.ts';
import { isSolanaAddress } from '../utils/addressUtils.ts';

// Docs: https://docs.coingecko.com/websocket/onchaintrade (G2, 0.1 credit per message, 100 pools per socket).
// ty, to and pu are relative to the pool's base token, so only pools where our token is the base are streamed.

const POOLS_PER_MINT = 3;

let stream: CoinGeckoStream | null = null;
let poolToMint = new Map<string, string>();
let day = '';
let count = 0;
let paused = false;
let resumeTimer: ReturnType<typeof setTimeout> | null = null;
export const liveTapeStats = { messages: 0, invalid: 0, events: 0, paused: false, pools: 0 };

const utcDay = () => new Date().toISOString().slice(0, 10);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const onMessage = (m: CgStreamMessage): void => {
  liveTapeStats.messages++;
  if (utcDay() !== day) {
    day = utcDay();
    count = 0;
  }
  if (++count > LIVE_TAPE_MAX_MSGS_PER_DAY && !paused) return void pauseUntilTomorrow();

  // Third-party payload: validate every field used.
  const mint = typeof m.pa === 'string' ? poolToMint.get(m.pa) : undefined;
  if (m.c !== 'G2' || m.n !== 'solana' || !mint || typeof m.tx !== 'string' || m.tx.length > 128 || !isSolanaAddress(m.txf)) {
    liveTapeStats.invalid++;
    return;
  }
  if ((m.ty !== 'b' && m.ty !== 's') || !fin(m.to) || !(m.to > 0) || !fin(m.pu) || !(m.pu > 0) || !fin(m.t)) {
    liveTapeStats.invalid++;
    return;
  }
  const ev = ingest(mint, {
    pool: m.pa as string,
    tx: m.tx,
    wallet: m.txf,
    qty: m.ty === 'b' ? m.to : -m.to,
    priceUsd: m.pu,
    volumeUsd: fin(m.vo) ? m.vo : null,
    at: new Date(m.t),
  });
  if (ev) liveTapeStats.events++;
};

function pauseUntilTomorrow(): void {
  paused = liveTapeStats.paused = true;
  const ms = Date.parse(`${utcDay()}T00:00:00Z`) + 86_400_000 - Date.now() + 5_000;
  console.warn(`[LiveTape] daily cap of ${LIVE_TAPE_MAX_MSGS_PER_DAY} messages reached, pausing for ${Math.round(ms / 60_000)} min`);
  void stream?.stop();
  stream = null;
  resumeTimer = setTimeout(() => {
    paused = liveTapeStats.paused = false;
    void startLiveTapeWorker();
  }, ms);
}

// Base side comes from the pool's base_token relationship: copycat tokens share symbols, so names are not proof.
async function poolsFor(mint: string): Promise<string[]> {
  const token = await prismaQuery.token.findUnique({ where: { mint }, select: { backfillState: true } });
  if (token?.backfillState !== 'done') return [];
  const { body } = await tokenPools(mint);
  return body.data
    .filter((p) => p.relationships.base_token.data.id === `solana_${mint}`)
    .sort((a, b) => Number(b.attributes.reserve_in_usd ?? 0) - Number(a.attributes.reserve_in_usd ?? 0))
    .slice(0, POOLS_PER_MINT)
    .map((p) => p.attributes.address);
}

export const startLiveTapeWorker = async (): Promise<void> => {
  if (stream || paused || !LIVE_TAPE_MINTS.length) return;
  clearTapes();
  poolToMint = new Map();
  for (const mint of LIVE_TAPE_MINTS) {
    if (!isSolanaAddress(mint)) continue;
    const pools = await poolsFor(mint);
    if (!pools.length) {
      console.warn(`[LiveTape] ${mint} skipped: not reconstructed or no base-side pool`);
      continue;
    }
    const trades = await prismaQuery.trade.findMany({
      where: { mint, anomalous: false },
      orderBy: { ts: 'asc' },
      select: { wallet: true, qty: true, priceUsd: true, ts: true },
    });
    loadTape(mint, computePositions(trades));
    pools.forEach((p) => poolToMint.set(p, mint));
  }
  liveTapeStats.pools = poolToMint.size;
  if (!poolToMint.size) return;

  stream = new CoinGeckoStream({
    channel: 'OnchainTrade',
    label: 'LiveTape',
    filter: { 'network_id:pool_addresses': [...poolToMint.keys()].map((p) => `solana:${p}`) },
    filterAction: 'set_pools',
    onMessage,
  });
  stream.start();
  console.log(`[LiveTape] streaming ${poolToMint.size} pools for ${new Set(poolToMint.values()).size} tokens`);
};

export const stopLiveTapeWorker = async (): Promise<void> => {
  if (resumeTimer) clearTimeout(resumeTimer);
  resumeTimer = null;
  await stream?.stop();
  stream = null;
};
