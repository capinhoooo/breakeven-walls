import { Card } from '@/components/elements/ui'
import type { CaseFile } from '@/lib/api'
import { fmtCompact, fmtDate, fmtPct, fmtPrice, fmtUsd } from '@/utils/num'
import { cnm } from '@/utils/style'

const W = 320
const H = 120

const outcomeText: Record<CaseFile['outcome'], string> = {
  rejected: 'Turned back',
  broken: 'Broke through',
  stalled: 'Stalled at the wall',
  untouched: 'Not reached',
}

/** Real moments when price climbed into a wall, replayed from the trade history. */
export default function CaseFiles({ cases, symbol, baseline }: { cases: CaseFile[]; symbol: string | null; baseline: number | null }) {
  if (!cases.length) return null
  return (
    <Card className="mt-4">
      <h2 className="text-lg font-semibold tracking-[-0.02em]">Case files: when price hit a wall</h2>
      <p className="mt-1 text-sm text-muted">
        The biggest times {symbol ? `$${symbol}` : 'this token'} climbed into a wall, replayed from every trade. Holders are counted as the wall stood before
        price arrived, so nothing here uses hindsight.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-3 [&>*]:min-w-0">
        {cases.map((c) => (
          <CaseCard key={c.touchedAt + c.lo} c={c} baseline={baseline} />
        ))}
      </div>
    </Card>
  )
}

export function CaseCard({ c: raw, baseline }: { c: CaseFile; baseline: number | null }) {
  // Start where the wall was measured (price below it), so the chart shows the climb into it.
  const fromSeen = raw.path.filter((p) => p.t >= raw.seenAt)
  const c = fromSeen.length >= 4 ? { ...raw, path: fromSeen } : raw
  const closes = c.path.map((p) => p.c)
  const min = Math.min(...closes, c.lo) * 0.97
  const max = Math.max(...closes, c.hi) * 1.03
  // Rounded so server and browser render identical attributes (Math.log differs in the last digit across engines).
  const r2 = (v: number) => Math.round(v * 100) / 100
  const ly = (v: number) => r2(H - ((Math.log(v) - Math.log(min)) / (Math.log(max) - Math.log(min))) * H)
  const x = (i: number) => r2((i / Math.max(1, c.path.length - 1)) * W)
  const touch = c.path.findIndex((p) => p.t >= c.touchedAt)
  const line = c.path.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${ly(p.c).toFixed(1)}`).join('')
  const good = c.outcome === 'rejected'

  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-line">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{fmtDate(c.touchedAt)}</p>
        <span className={cnm('rounded-full px-2 py-0.5 text-xs font-medium', good ? 'bg-foam text-forest' : 'bg-sun/25 text-night')}>
          {outcomeText[c.outcome]}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-3 h-28 w-full" role="img" aria-label={`Price around the touch on ${fmtDate(c.touchedAt)}`}>
        <rect x={0} y={ly(c.hi)} width={W} height={r2(Math.max(2, ly(c.lo) - ly(c.hi)))} className="fill-mint/25" />
        {touch >= 0 && <line x1={x(touch)} x2={x(touch)} y1={0} y2={H} className="stroke-night/25" strokeDasharray="3 3" />}
        <path d={line} className="fill-none stroke-emerald" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {/* The touch is decided by the period's high, which closes don't show. */}
        {touch >= 0 && <line x1={x(touch)} x2={x(touch)} y1={ly(c.lo) - 5} y2={ly(c.lo) + 5} className="stroke-coral" strokeWidth={6} strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      </svg>
      <p className="mt-1 text-[11px] text-faint">
        Wall {fmtPrice(c.lo)} to {fmtPrice(c.hi)}, from when it was measured to 3 days after the touch (dot)
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <Fact k="Wall size" v={`${fmtPct(c.pctFloat)} of float`} />
        <Fact k="Holders at even" v={fmtCompact(c.holders)} />
        <Fact k="Sold on arrival" v={`${fmtCompact(c.sellers)} holders`} />
        <Fact k="Dollars sold" v={`${fmtUsd(c.usdSold)} (${fmtPct(c.soldShare * 100)})`} />
        <Fact k="Vs a normal 4h" v={pace(c.soldShare, baseline)} />
        <Fact k="24h later" v={c.change24h === null ? '–' : `${c.change24h >= 0 ? '+' : ''}${fmtPct(c.change24h * 100)} vs wall`} />
      </dl>
    </div>
  )
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="truncate font-medium tnum">{v}</dd>
    </div>
  )
}

// Baseline: share of supply holders just below their cost sell in an ordinary 4h period on this token.
function pace(share: number, baseline: number | null): string {
  if (!baseline || baseline <= 0) return '–'
  const x = share / baseline
  return x >= 1.1 ? `${x.toFixed(1)}x faster` : x <= 0.9 ? `${(1 / x).toFixed(1)}x slower` : 'about usual'
}
