import { createFileRoute, notFound } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import WallChart from '@/components/charts/WallChart'
import { LogoMark } from '@/components/brand/Logo'
import { TokenAvatar } from '@/components/elements/ui'
import { ApiError } from '@/lib/api'
import { fullWallsQuery, ohlcvQuery, tokenQuery } from '@/lib/queries'
import { fmtPct, fmtPrice } from '@/utils/num'

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

// Chrome-free chart for iframes in articles and dashboards. Only full reconstructions are embeddable.
export const Route = createFileRoute('/embed/$mint')({
  beforeLoad: ({ params }) => {
    if (!BASE58.test(params.mint)) throw notFound()
  },
  loader: async ({ context, params }) => {
    try {
      // Sequential: an unknown mint stops at the snapshot 404 before any token lookup spends credits.
      await context.queryClient.ensureQueryData(fullWallsQuery(params.mint))
      await context.queryClient.ensureQueryData(tokenQuery(params.mint))
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) throw notFound()
      throw err
    }
  },
  head: () => ({ meta: [{ title: 'Break-even walls' }, { name: 'robots', content: 'noindex' }] }),
  component: Embed,
})

function Embed() {
  const { mint } = Route.useParams()
  const { data: snap } = useQuery(fullWallsQuery(mint))
  const { data: info } = useQuery(tokenQuery(mint))
  const candles = useQuery(ohlcvQuery(mint))
  if (!snap) return null
  const d = snap.distribution
  const t = info?.token
  const wall = d.walls[0]
  const pageUrl = typeof window === 'undefined' ? `/token/${mint}` : `${window.location.origin}/token/${mint}`

  return (
    <div className="min-h-screen bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <TokenAvatar src={t?.imageUrl ?? null} symbol={t?.symbol ?? null} size={32} />
          <div>
            <p className="font-display text-lg leading-none font-semibold tracking-[-0.03em]">{t?.symbol} break-even walls</p>
            <p className="mt-1 text-xs text-muted tnum">
              {fmtPrice(d.price)}
              {wall && ` · ${fmtPct(wall.pctFloat)} of float breaks even ${wall.distancePct < 0.5 ? 'at price' : `+${fmtPct(wall.distancePct)} up`}`}
            </p>
          </div>
        </div>
        <a href={pageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-wash px-3 py-1.5 text-xs font-medium text-forest hover:bg-foam">
          <LogoMark className="h-3.5" /> Open full analysis
        </a>
      </div>
      <div className="mt-3">
        {candles.data ? (
          <WallChart candles={candles.data.candles} buckets={d.buckets} walls={d.walls} price={d.price} float={d.float} />
        ) : (
          <div className="grid h-64 place-items-center text-sm text-muted">Loading price history…</div>
        )}
      </div>
      <p className="mt-2 text-[11px] text-faint">
        <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">On-chain data provided by GeckoTerminal</a> · Walls computed by Break-Even Walls
      </p>
    </div>
  )
}
