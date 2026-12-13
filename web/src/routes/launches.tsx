import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Card, Container, Eyebrow, H2, TokenAvatar } from '@/components/elements/ui'
import { geckoPoolUrl } from '@/lib/api'
import type { LaunchStats } from '@/lib/api'
import { healthQuery, launchStatsQuery, launchesQuery } from '@/lib/queries'
import { shortAddr } from '@/utils/num'

export const Route = createFileRoute('/launches')({
  loader: async ({ context }) => {
    await Promise.allSettled([
      context.queryClient.ensureQueryData(launchesQuery),
      context.queryClient.ensureQueryData(launchStatsQuery),
      context.queryClient.ensureQueryData(healthQuery),
    ])
  },
  head: () => ({
    meta: [
      { title: 'Just graduated | Break-Even Walls' },
      {
        name: 'description',
        content: 'Solana tokens that just graduated from a launchpad to a DEX, live from the CoinGecko stream. Open any of them to see where its first holders break even.',
      },
    ],
  }),
  component: Launches,
})

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86_400)}d ago`
}

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

function Launches() {
  const launches = useQuery(launchesQuery)
  const stats = useQuery(launchStatsQuery)
  const now = useNow(15_000)
  const health = useQuery(healthQuery).data
  const feed = health?.launchFeed ?? (health?.mode.startsWith('read-only') ? 'off' : 'stream')
  const recorded = feed === 'off'
  const rows = launches.data ?? []
  const lastHour = rows.filter((r) => now - new Date(r.at).getTime() < 3_600_000).length

  return (
    <Container wide className="pt-[112px] pb-20">
      <Eyebrow>{recorded ? 'Recorded from the CoinGecko stream' : 'Live from the CoinGecko stream'}</Eyebrow>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-[640px]">
          <H2>Just graduated</H2>
          <p className="mt-4 text-[17px] leading-relaxed text-muted">
            Tokens that filled their launchpad bonding curve and moved to a real pool. Their first holders are setting the walls right now. Open one and we
            rebuild every trade since launch, usually in under a minute.
          </p>
        </div>
        <div className="flex gap-3">
          <Stat label="In the last hour" value={launches.isSuccess ? (lastHour >= 60 ? '60+' : String(lastHour)) : '–'} />
          <Stat label="Recorded so far" value={stats.data ? total(stats.data).toLocaleString('en-US') : '–'} />
        </div>
      </div>

      {recorded && (
        <p className="mt-6 rounded-2xl bg-sun/15 px-4 py-3 text-sm text-night">
          You’re looking at recorded data: this copy runs without a CoinGecko key, so the feed isn’t live and these tokens can’t be rebuilt here.
          The deployed site streams graduations as they happen.
        </p>
      )}

      {stats.data && <DailyBars stats={stats.data} />}

      <Card className="mt-6 bg-white p-0 ring-1 ring-line">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-mint opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald" />
            </span>
            Latest graduations
          </p>
          <p className="text-xs text-faint">{recorded ? 'Recorded' : 'Refreshes every 30 seconds'}</p>
        </div>
        {launches.isError && <p className="px-5 py-10 text-center text-sm text-muted">The launch feed isn’t reachable right now.</p>}
        {launches.isSuccess && rows.length === 0 && (
          <p className="px-5 py-10 text-center text-sm text-muted">No graduations recorded yet. The feed runs when the backend has a CoinGecko key.</p>
        )}
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.mint} className="flex items-center gap-3 px-5 py-3">
              <TokenAvatar src={r.imageUrl} symbol={r.symbol} size={34} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium">
                  {r.symbol ?? shortAddr(r.mint)}
                  {r.name && r.name !== r.symbol && <span className="ml-2 font-normal text-muted">{r.name}</span>}
                </p>
                <p className="font-mono text-xs text-faint">{shortAddr(r.mint, 6)}</p>
              </div>
              <span className="hidden w-20 text-right text-sm text-muted tnum sm:block" suppressHydrationWarning>
                {ago(r.at, now)}
              </span>
              {r.pool && (
                <a
                  href={geckoPoolUrl(r.pool)}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden items-center gap-1 rounded-full px-3 py-1.5 text-sm text-muted hover:bg-wash hover:text-night md:inline-flex"
                >
                  Pool <ArrowUpRight className="size-3.5" />
                </a>
              )}
              <Link
                to="/token/$mint"
                params={{ mint: r.mint }}
                className="inline-flex h-9 items-center rounded-full bg-night px-4 text-sm font-medium text-white hover:bg-forest"
              >
                See walls
              </Link>
            </li>
          ))}
        </ul>
      </Card>

      <p className="mt-3 px-1 text-xs text-faint">
        Graduations stream from the CoinGecko API <code className="font-mono">OnchainNewToken</code> WebSocket.{' '}
        <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
          On-chain data provided by GeckoTerminal
        </a>
        .
      </p>
    </Container>
  )
}

function total(s: LaunchStats): number {
  return s.series.reduce((n, d) => n + d.launchpad_graduated, 0)
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[132px] rounded-2xl bg-wash px-4 py-3">
      <p className="font-display text-[28px] leading-none font-semibold tracking-[-0.03em] tnum">{value}</p>
      <p className="mt-1.5 text-xs text-muted">{label}</p>
    </div>
  )
}

// Daily graduations since the feed started recording; leading empty days are dropped.
function DailyBars({ stats }: { stats: LaunchStats }) {
  const first = stats.series.findIndex((d) => d.launchpad_graduated > 0)
  if (first === -1) return null
  const days = stats.series.slice(first)
  const max = Math.max(...days.map((d) => d.launchpad_graduated), 1)
  const today = new Date().toISOString().slice(0, 10)
  return (
    <Card className="mt-8">
      <p className="text-sm font-medium">Graduations per day (UTC)</p>
      <div className="mt-4 flex h-28 items-end gap-2">
        {days.map((d) => (
          <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <span className="text-[11px] text-muted tnum">{d.launchpad_graduated.toLocaleString('en-US')}</span>
            <div
              className={d.day === today ? 'w-full max-w-12 rounded-md bg-mint/60' : 'w-full max-w-12 rounded-md bg-emerald'}
              style={{ height: `${Math.max(3, (d.launchpad_graduated / max) * 100)}%` }}
              title={d.day === today ? 'Today so far' : undefined}
            />
            <span className="text-[11px] text-faint tnum">{d.day.slice(5)}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-faint">The first day is partial: recording started when the feed was switched on. Today’s bar is still filling.</p>
    </Card>
  )
}
