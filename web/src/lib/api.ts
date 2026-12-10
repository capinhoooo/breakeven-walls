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

