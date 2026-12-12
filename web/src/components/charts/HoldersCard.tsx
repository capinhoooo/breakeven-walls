import { useQuery } from '@tanstack/react-query'
import { Card } from '@/components/elements/ui'
import { holdersChartQuery } from '@/lib/queries'
import { fmtDate, fmtPct } from '@/utils/num'

const W = 640
const H = 140

/** Holder count over time from CoinGecko holders_chart. Hidden when the token has no history yet. */
export default function HoldersCard({ mint }: { mint: string }) {
  const { data } = useQuery(holdersChartQuery(mint))
  const pts = data?.points.filter(([, n]) => Number.isFinite(n)) ?? []
  if (pts.length < 2) return null

  const counts = pts.map(([, n]) => n)
  const min = Math.min(...counts)
  const max = Math.max(...counts)
  const span = max - min || 1
  const x = (i: number) => (i / (pts.length - 1)) * W
  const y = (n: number) => H - 8 - ((n - min) / span) * (H - 16)
  const line = pts.map(([, n], i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(n).toFixed(1)}`).join('')
  const last = counts.at(-1)!
  const peak = max
  const fromPeak = peak > 0 ? last / peak - 1 : 0

  return (
    <Card className="mt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Holders over time</h2>
          <p className="mt-1 text-sm text-muted">
            {last.toLocaleString('en-US')} holders now
            {fromPeak < -0.005 && `, ${fmtPct(-fromPeak * 100)} below the peak of ${peak.toLocaleString('en-US')}`}.
          </p>
        </div>
        <p className="text-xs text-faint">
          {fmtDate(pts[0][0])} to {fmtDate(pts.at(-1)![0])}
        </p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-4 h-36 w-full" role="img" aria-label="Holder count over time">
        <path d={`${line}L${W},${H}L0,${H}Z`} className="fill-mint/20" />
        <path d={line} className="fill-none stroke-emerald" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="mt-2 text-xs text-faint">
        From CoinGecko <code className="font-mono">holders_chart</code>.{' '}
        <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer" className="hover:underline">
          On-chain data provided by GeckoTerminal
        </a>
      </p>
    </Card>
  )
}
