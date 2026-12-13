import { createIsomorphicFn } from '@tanstack/react-start'
import { env } from '@/env'

export const API_URL = env.VITE_API_URL.replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message)
  }
}

// During SSR every request leaves from our web server's IP. With a shared secret the backend rate-limits
// per visitor instead. SSR_SHARED_SECRET is server-only (no VITE_ prefix) and never reaches the browser.
const ssrHeaders = createIsomorphicFn()
  .server(async (): Promise<Record<string, string>> => {
    const secret = process.env.SSR_SHARED_SECRET
    if (!secret) return {}
    try {
      const { getRequestIP } = await import('@tanstack/react-start/server')
      const ip = getRequestIP({ xForwardedFor: true })
      return ip ? { 'x-ssr-key': secret, 'x-client-ip': ip } : {}
    } catch {
      return {}
    }
  })
  .client(async (): Promise<Record<string, string>> => ({}))

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { headers: await ssrHeaders() })
  const body = (await res.json().catch(() => null)) as {
    success?: boolean
    data?: T
    error?: { code?: string; message?: string }
  } | null
  if (!res.ok || !body?.success) {
    throw new ApiError(body?.error?.message ?? `Request failed (${res.status})`, res.status, body?.error?.code)
  }
  return body.data as T
}

async function post<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method: 'POST' })
  const body = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: { code?: string; message?: string } } | null
  if (!res.ok || !body?.success) {
    throw new ApiError(body?.error?.message ?? `Request failed (${res.status})`, res.status, body?.error?.code)
  }
  return body.data as T
}

export type Ci = [number, number] | null

export interface Estimate {
  ageDays: number
  estTrades: number
  estCredits: number
  maxCredits: number
  allowed: boolean
}

export type TapeKind = 'buy' | 'breakeven_exit' | 'loss_exit' | 'profit_exit' | 'untracked_sell'

export interface TapeEvent {
  mint: string
  tx: string
  wallet: string
  kind: TapeKind
  qty: number
  priceUsd: number
  volumeUsd: number | null
  basis: number | null
  vsBasis: number | null
  at: string
}

export interface TapeStats {
  since: string
  buys: number
  sells: number
  breakevenExits: number
  breakevenExitQty: number
  trackedSells: number
}

export interface LivePrice {
  price: number
  at: string
}

export interface Wall {
  lo: number
  hi: number
  supply: number
  wallets: number
  pctFloat: number
  distancePct: number
  medianAgeDays: number
}

export interface Bucket {
  lo: number
  hi: number
  wallets: number
  inProfit: number
  underwater: number
}

export interface LeaderRow {
  mint: string
  symbol: string | null
  name: string | null
  imageUrl: string | null
  launchpad: string | null
  firstPoolAt: string | null
  holderCount: number | null
  tradeCount: number
  historyComplete: boolean
  snapshotId: string | null
  snapshotAt: string | null
  coverage: number | null
  nearestWall: Wall | null
  strength: number | null
  livePrice: LivePrice | null
  nearestSellUsd: number | null
}

export interface ScheduleBin {
  binPct: number
  sellRate: number
  walletDays: number
  sells?: number
}

export interface Strength {
  ratio: number | null
  ci: Ci
  enough: boolean
  reason: string | null
  touches: number
  wallets: number
  schedule: ScheduleBin[]
  placebo: { up25: number | null; down20: number | null }
}

export interface Validation {
  compared: number
  within2pct: number
  netWithin2pct?: number
}

export interface WallsSnapshot {
  id: string
  sha256: string
  attestation: string | null
  historyComplete?: boolean
  mint: string
  /** full: rebuilt from every trade. sampled: quick view from top holders' CoinGecko cost data. */
  mode: 'full' | 'sampled'
  generatedAt: string
  /** Sampled only: null when CoinGecko returned no holder rows (token too new to be indexed). */
  supplyEstimate?: number | null
  // Full reconstructions only.
  tradeRange?: { first: string; last: string; count: number }
  strength?: Strength
  validation?: Validation | null
  wallTest?: {
    decisions: number
    wall: Record<'rejected' | 'broken' | 'stalled' | 'untouched', number>
    thin: Record<'rejected' | 'broken' | 'stalled' | 'untouched', number>
    caseFiles?: CaseFile[]
  } | null
  /** Expected selling if price reaches each wall, from this token's measured break-even sell share. */
  sellPressure?: {
    share: number
    shareCi: Ci
    baseline: number | null
    periodHours: number
    walls: { lo: number; hi: number; usd: number; usdCi: Ci }[]
  } | null
  /** Live price from CoinGecko, outside the attested payload. Null when the upstream call failed. */
  live?: LivePrice | null
  completeness?: { complete: boolean; medianRatio: number | null; daysCompared: number } | null
  distribution: {
    price: number
    /** Price the snapshot was built at; `price` is re-anchored to the live price when one is known. */
    snapshotPrice: number
    float: number
    coverage: number
    inProfit: number
    underwater: number
    walls: Wall[]
    buckets: Bucket[]
    supplyToClear: { price: number; supply: number; pctFloat: number }[]
  }
  reconciliation?: { holders: number; geckoTerminalHolders?: number; balancesSumToSupply?: boolean }
  sources: { path: string; sha256: string; fetchedAt: string }[]
  balanceSource?: string
  basisSources?: { trades: number; transferAtMarket: number; transferInheritedFromSender: number; transferCalls: number }
}

export interface TokenInfo {
  token: {
    mint: string
    symbol: string | null
    name: string | null
    imageUrl: string | null
    launchpad: string | null
    firstPoolAt: string | null
    tradeCount: number
    holderCount: number | null
    backfillState: string
    pools: { address: string; dex: string; name: string; reserveUsd: number }[]
  } | null
  snapshots: { id: string; day: string; sha256: string; attestation: string | null; createdAt: string }[]
  /** A real holder with a short recorded history, for "try a real holder". */
  sampleHolder?: string | null
  activity: {
    pool: string
    h1: { traders: number | null; buys: number; sells: number } | null
    h24: { traders: number | null; buys: number; sells: number } | null
    source: { path: string; sha256: string }
  } | null
}

export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface CaseFile {
  seenAt: string
  touchedAt: string
  lo: number
  hi: number
  supply: number
  pctFloat: number
  holders: number
  sellers: number
  tokensSold: number
  usdSold: number
  soldShare: number
  outcome: 'rejected' | 'broken' | 'stalled' | 'untouched'
  change24h: number | null
  path: { t: string; c: number }[]
}

export interface Study {
  tokens: number
  ratio: number
  ci: Ci
  touches: number
  touchSells: number
  wallets: number
  schedule: ScheduleBin[]
  placebo: { up25: number | null; down20: number | null }
  excessOverPlacebo: { ratio: number | null; ci: Ci; tokensAbove1: number }
  jumpAtBreakEven: { ratio: number | null; ci: Ci }
  wallTest: {
    ratio: number | null
    ci: Ci
    tokens: number
    wall: { rejected: number; resolved: number; rate: number }
    thin: { rejected: number; resolved: number; rate: number }
  } | null
  supplySold?: { touch: number; under: number; tokens: number; ratio: number | null; ci: Ci } | null
  featuredCase?: { mint: string; symbol: string | null; baseline: number | null; case: CaseFile } | null
  perToken: { mint: string; symbol: string | null; ratio: number | null; ci: Ci; enough: boolean; touches: number }[]
  excluded: { mint: string; symbol: string | null; reason: string }[]
  gate: { minCompared: number; minValidatedShare: number }
  snapshots: { id: string; mint: string; sha256: string; attestation: string | null }[]
}

export interface Report {
  week: string
  sha256: string
  attestation: string | null
  attestTx: string | null
  payload: { summary: string[]; generatedAt: string }
}

export interface Verify {
  payloadMatches: boolean
  onchainMatches: boolean | null
  attestation: string | null
  attestTx: string | null
  cluster: string
  storedSha256: string
  recomputedSha256: string
}

export interface WalletBasis {
  address: string
  mint: string
  ours: { qty: number; basis: number; buys: number; sells: number; firstBuyAt: string | null } | null
  basis: number | null
  basisSource: string
  price: number
  /** Share of tracked supply whose cost basis is above this wallet's. */
  deeperPct: number | null
  snapshotId: string | null
}

export type LaunchType = 'launchpad_new' | 'launchpad_graduated' | 'dex_new'

export interface LaunchEvent {
  type: LaunchType
  mint: string
  name: string | null
  symbol: string | null
  pool: string | null
  fromPool: string | null
  imageUrl: string | null
  at: string
}

export interface LaunchStats {
  days: number
  since: string
  series: ({ day: string } & Record<LaunchType, number>)[]
}

export interface HoldersChart {
  points: [string, number][]
  source: { path: string; sha256: string }
}

export const api = {
  leaderboard: () => get<LeaderRow[]>('/token'),
  token: (mint: string) => get<TokenInfo>(`/token/${mint}`),
  walls: (mint: string) => get<WallsSnapshot>(`/token/${mint}/walls`).then(anchorLive),
  fullWalls: (mint: string) => get<WallsSnapshot>(`/token/${mint}/walls?mode=full`).then(anchorLive),
  estimate: (mint: string) => get<Estimate>(`/token/${mint}/estimate`),
  reconstruct: (mint: string) => post<{ state: string; queued: boolean }>(`/token/${mint}/reconstruct`),
  live: () => get<{ mints: string[]; breakevenBand: number }>('/live'),
  liveToken: (mint: string) => get<{ recent: TapeEvent[]; stats: TapeStats }>(`/live/${mint}`),
  ohlcv: (mint: string) => get<{ pool: string | null; dex: string | null; candles: Candle[] }>(`/token/${mint}/ohlcv?tf=hour`),
  study: () => get<Study>('/reports/study'),
  report: () => get<Report>('/reports/latest'),
  verify: (id: string) => get<Verify>(`/snapshot/${id}/verify`),
  walletBasis: (address: string, mint: string) => get<WalletBasis>(`/wallet/${address}/basis/${mint}`),
  health: () => get<{ mode: string; apiTier: 'pro' | 'demo' | 'keyless'; launchFeed?: 'stream' | 'off' }>('/health'),
  holdersChart: (mint: string) => get<HoldersChart>(`/token/${mint}/holders-chart`),
  launches: (limit = 50) => get<LaunchEvent[]>(`/launches/recent?type=launchpad_graduated&limit=${limit}`),
  launchStats: (days = 14) => get<LaunchStats>(`/launches/stats?days=${days}`),
}

export const liveStreamUrl = (mint: string) => `${API_URL}/live/${mint}/stream`
export const ogCardUrl = (mint: string) => `${API_URL}/og/token/${mint}.png`
export const blinkUrl = (mint: string) =>
  `https://dial.to/?action=${encodeURIComponent(`solana-action:${API_URL}/api/actions/walls/${mint}`)}&cluster=mainnet`
export const geckoPoolUrl = (pool: string) => `https://www.geckoterminal.com/solana/pools/${pool}`
export const explorerAccount = (address: string, cluster = 'devnet') =>
  `https://explorer.solana.com/address/${address}${cluster === 'mainnet' ? '' : `?cluster=${cluster}`}`
export const explorerTx = (sig: string, cluster = 'devnet') =>
  `https://explorer.solana.com/tx/${sig}${cluster === 'mainnet' ? '' : `?cluster=${cluster}`}`

/**
 * Snapshots freeze the price they were built at. Re-measure walls from the live price so distances stay true:
 * keeps only walls still above price, distance 0 when price is inside one, nearest first.
 */
export function anchorLive(snap: WallsSnapshot): WallsSnapshot {
  const d = snap.distribution
  const price = snap.live?.price ?? d.price
  const walls = d.walls
    .filter((w) => w.hi > price)
    .map((w) => ({ ...w, distancePct: Math.max(0, ((w.lo - price) / price) * 100) }))
    .sort((a, b) => a.distancePct - b.distancePct)
  return { ...snap, distribution: { ...d, snapshotPrice: d.price, price, walls } }
}
