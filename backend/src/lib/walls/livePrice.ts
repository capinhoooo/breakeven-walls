import { tokenPrices } from '../coingecko/onchain.ts';

// Snapshots freeze the price they were built at; pages re-measure walls against this live price.
const TTL_MS = 60_000;
// Pages never wait longer than this; a slower fetch still fills the cache for the next request.
const MAX_WAIT_MS = 2_500;
// price null = upstream has none; cached too, so unknown mints don't force a refetch on every request.
const cache = new Map<string, { price: number | null; at: number }>();
let inflight: Promise<void> | null = null;

export interface LivePrice {
  price: number;
  at: string;
}

/** Live USD prices, cached for a minute. Upstream failures return what is cached, so pages fall back to snapshot prices. */
export async function livePrices(mints: string[]): Promise<Map<string, LivePrice>> {
  const now = Date.now();
  const stale = mints.filter((m) => (cache.get(m)?.at ?? 0) < now - TTL_MS);
  if (stale.length) {
    // One fetch at a time; concurrent requests wait on it instead of queueing more upstream calls.
    inflight ??= tokenPrices(stale)
      .then((prices) => {
        const at = Date.now();
        for (const m of stale) cache.set(m, { price: prices.get(m) ?? cache.get(m)?.price ?? null, at });
      })
      .catch((err: Error) => console.warn('[LivePrice] fetch failed, serving cached prices:', err.message))
      .finally(() => (inflight = null));
    // Stale-while-revalidate: only wait when some mint has never been priced.
    if (stale.some((m) => !cache.has(m))) await Promise.race([inflight, new Promise((r) => setTimeout(r, MAX_WAIT_MS))]);
  }
  const out = new Map<string, LivePrice>();
  for (const m of mints) {
    const hit = cache.get(m);
    if (hit?.price != null) out.set(m, { price: hit.price, at: new Date(hit.at).toISOString() });
  }
  return out;
}

interface Band {
  lo: number;
  hi: number;
}

/** Walls still above a price, with distance from it to each wall's lower edge (0 when price is inside the wall). */
export function wallsAbove<W extends Band>(walls: W[], price: number): (W & { distancePct: number })[] {
  return walls
    .filter((w) => w.hi > price)
    .map((w) => ({ ...w, distancePct: Math.max(0, ((w.lo - price) / price) * 100) }))
    .sort((a, b) => a.distancePct - b.distancePct);
}
