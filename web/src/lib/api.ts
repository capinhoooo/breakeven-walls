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

