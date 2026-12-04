// Cost-basis distribution, walls and supply to clear (TECH_RESEARCH 3.2 steps 7 and 8).

export interface HolderBasis {
  wallet: string;
  balance: number; // tokens (UI units)
  basis: number | null; // USD average cost; null = unknown (transfer in, airdrop, untracked)
  firstBuyAt: Date | null;
}

export interface Bucket {
  lo: number;
  hi: number;
  underwater: number; // supply whose basis is above the current price
  inProfit: number;
  wallets: number;
}

export interface Wall {
  lo: number;
  hi: number;
  supply: number;
  pctFloat: number;
  wallets: number;
  medianAgeDays: number | null;
  distancePct: number; // from current price to the band's lower edge
}

export interface Distribution {
  price: number;
  float: number;
  known: number; // supply with a known basis
  unknown: number;
  coverage: number; // known / float
  underwater: number;
  inProfit: number;
  buckets: Bucket[];
  walls: Wall[];
  supplyToClear: { price: number; supply: number; pctFloat: number }[];
}

const BINS = 80;
const MIN_WALL_PCT = 0.5; // a wall must hold at least 0.5% of float

const quantile = (sorted: number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))]!;

export function buildDistribution(holders: HolderBasis[], price: number, float: number, now = new Date()): Distribution {
  const known = holders.filter((h) => h.basis !== null && h.basis > 0 && h.balance > 0);
  const knownSupply = known.reduce((s, h) => s + h.balance, 0);
  const unknown = Math.max(0, holders.reduce((s, h) => s + h.balance, 0) - knownSupply);
  const denom = float > 0 ? float : knownSupply + unknown;

  const empty: Distribution = {
    price,
    float: denom,
    known: knownSupply,
    unknown,
    coverage: denom ? knownSupply / denom : 0,
    underwater: 0,
    inProfit: 0,
    buckets: [],
    walls: [],
    supplyToClear: [],
  };
  if (!known.length || !(price > 0)) return empty;

  // Clip the range to the 0.5 to 99.5 percentiles of basis (always including price) so a few
  // absurd fills do not flatten the chart.
  const bases = known.map((h) => h.basis!).sort((a, b) => a - b);
  const min = Math.min(quantile(bases, 0.005), price) * 0.98;
  const max = Math.max(quantile(bases, 0.995), price) * 1.02;
  const lmin = Math.log(min);
  const step = (Math.log(max) - lmin) / BINS;

  const buckets: Bucket[] = Array.from({ length: BINS }, (_, i) => ({
    lo: Math.exp(lmin + i * step),
    hi: Math.exp(lmin + (i + 1) * step),
    underwater: 0,
    inProfit: 0,
    wallets: 0,
  }));
  const ages: number[][] = Array.from({ length: BINS }, () => []);

  let underwater = 0;
  let inProfit = 0;
  for (const h of known) {
    const i = Math.min(BINS - 1, Math.max(0, Math.floor((Math.log(h.basis!) - lmin) / step)));
    const b = buckets[i]!;
    if (h.basis! > price) {
      b.underwater += h.balance;
      underwater += h.balance;
    } else {
      b.inProfit += h.balance;
      inProfit += h.balance;
    }
    b.wallets++;
    if (h.firstBuyAt) ages[i]!.push((now.getTime() - h.firstBuyAt.getTime()) / 86_400_000);
  }

  // Walls: local maxima of 3-bin smoothed underwater supply above price, merged with neighbours
  // down to half the peak.
  const above = buckets.map((b, i) => (b.lo >= price || b.hi > price ? i : -1)).filter((i) => i >= 0);
  const smooth = (i: number) =>
    i < 0 || i >= BINS ? 0 : ((buckets[i - 1]?.underwater ?? 0) + buckets[i]!.underwater * 2 + (buckets[i + 1]?.underwater ?? 0)) / 4;
  const walls: Wall[] = [];
  const used = new Set<number>();
  for (const i of above) {
    const s = smooth(i);
    if (s <= 0 || s < smooth(i - 1) || s < smooth(i + 1) || used.has(i)) continue;
    let l = i;
    let r = i;
    while (above.includes(l - 1) && buckets[l - 1]!.underwater >= s / 2 && !used.has(l - 1)) l--;
    while (above.includes(r + 1) && buckets[r + 1]!.underwater >= s / 2 && !used.has(r + 1)) r++;
    let supply = 0;
    let wallets = 0;
    const a: number[] = [];
    for (let k = l; k <= r; k++) {
      used.add(k);
      supply += buckets[k]!.underwater;
      wallets += buckets[k]!.wallets;
      a.push(...ages[k]!);
    }
    const pctFloat = (supply / denom) * 100;
    if (pctFloat < MIN_WALL_PCT) continue;
    a.sort((x, y) => x - y);
    const lo = Math.max(buckets[l]!.lo, price);
    walls.push({
      lo,
      hi: buckets[r]!.hi,
      supply,
      pctFloat,
      wallets,
      medianAgeDays: a.length ? a[Math.floor(a.length / 2)]! : null,
      distancePct: ((lo - price) / price) * 100,
    });
  }
  walls.sort((x, y) => y.supply - x.supply);

  // Cumulative underwater supply a rally has to absorb to reach each price above the current one.
  const supplyToClear: Distribution['supplyToClear'] = [];
  let cum = 0;
  for (const b of buckets) {
    if (b.hi <= price) continue;
    cum += b.underwater;
    supplyToClear.push({ price: b.hi, supply: cum, pctFloat: (cum / denom) * 100 });
  }

  return {
    price,
    float: denom,
    known: knownSupply,
    unknown,
    coverage: denom ? knownSupply / denom : 0,
    underwater,
    inProfit,
    buckets,
    walls: walls.slice(0, 8),
    supplyToClear,
  };
}
