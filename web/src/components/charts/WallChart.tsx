import { useMemo, useState } from 'react'
import type { Bucket, Candle, Wall } from '@/lib/api'
import { fmtPct, fmtPrice } from '@/utils/num'

const W = 960
const H = 440
const PLOT_R = 748
const HIST_L = 772
const PAD_T = 20
const PAD_B = 28
const MAX_CANDLES = 120
const MAX_CANDLE_W = 14

interface Props {
  candles: Candle[]
  buckets: Bucket[]
  walls: Wall[]
  price: number
  float: number
}

/** Price on a log scale, walls as bands, and underwater supply by break-even price on the right. */
export default function WallChart({ candles, buckets, walls, price, float }: Props) {
  const [hoverY, setHoverY] = useState<number | null>(null)
  const recent = candles.slice(-MAX_CANDLES)

  const { y, inv, lo, hi } = useMemo(() => {
    const lows = recent.map((c) => c.low).filter((v) => v > 0)
    const highs = recent.map((c) => c.high)
    let lo = Math.min(price * 0.55, ...lows)
    let hi = Math.max(price * 1.7, ...highs, ...walls.filter((w) => w.lo < price * 3).map((w) => w.hi))
    lo = Math.max(lo, buckets[0]?.lo ?? lo)
    hi = Math.min(hi, buckets.at(-1)?.hi ?? hi)
    const L0 = Math.log(lo)
    const L1 = Math.log(hi)
    // Rounded so server and browser agree to the attribute (Math.log differs in the last digit across engines).
    const y = (p: number) => Math.round((PAD_T + (1 - (Math.log(p) - L0) / (L1 - L0)) * (H - PAD_T - PAD_B)) * 100) / 100
    const inv = (py: number) => Math.exp(L0 + (1 - (py - PAD_T) / (H - PAD_T - PAD_B)) * (L1 - L0))
    return { y, inv, lo, hi }
  }, [recent, price, walls, buckets])

  const visible = buckets.filter((b) => b.hi > lo && b.lo < hi)
  const maxUw = Math.max(1, ...visible.map((b) => Math.max(b.underwater, b.inProfit)))
  // Young tokens have few candles: cap the width and anchor them to the right edge.
  const cw = Math.min(PLOT_R / Math.max(recent.length, 1), MAX_CANDLE_W)
  const x0 = PLOT_R - cw * recent.length
  const ticks = Array.from({ length: 5 }, (_, i) => inv(PAD_T + (i * (H - PAD_T - PAD_B)) / 4))

  const hoverPrice = hoverY == null ? null : inv(hoverY)
  const hoverBucket = hoverPrice == null ? null : buckets.find((b) => hoverPrice >= b.lo && hoverPrice < b.hi)

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full touch-none select-none"
        role="img"
        aria-label="Price history with break-even walls"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const py = ((e.clientY - r.top) / r.height) * H
          setHoverY(py > PAD_T && py < H - PAD_B ? py : null)
        }}
        onPointerLeave={() => setHoverY(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={0} x2={PLOT_R} y1={y(t)} y2={y(t)} stroke="var(--color-line)" />
            <text x={6} y={y(t) - 5} className="fill-night/40 text-[11px] tnum">{fmtPrice(t)}</text>
          </g>
        ))}

        {walls.filter((w) => w.hi > lo && w.lo < hi).map((w) => {
          const top = y(Math.min(w.hi, hi))
          const bot = y(Math.max(w.lo, lo))
          return (
            <g key={w.lo}>
              <rect x={0} width={PLOT_R} y={top} height={Math.max(2, bot - top)} fill="var(--color-mint)" opacity={0.16} />
              <line x1={0} x2={PLOT_R} y1={bot} y2={bot} stroke="var(--color-emerald)" strokeWidth={1.5} strokeDasharray="2 4" />
              <text x={PLOT_R - 8} y={top + 16} textAnchor="end" className="fill-emerald text-[12px] font-semibold">
                Wall · {fmtPct(w.pctFloat)} of float · {w.wallets} wallets
              </text>
            </g>
          )
        })}

        {recent.map((c, i) => {
          const x = x0 + i * cw + cw / 2
          const up = c.close >= c.open
          const bodyTop = y(Math.max(c.open, c.close))
          const bodyBot = y(Math.min(c.open, c.close))
          return (
            <g key={c.time}>
              <line x1={x} x2={x} y1={y(Math.min(c.high, hi))} y2={y(Math.max(c.low, lo))} stroke={up ? '#2E7D5B' : '#0E3B2E'} strokeOpacity={0.55} />
              <rect
                x={x - cw * 0.32}
                width={cw * 0.64}
                y={bodyTop}
                height={Math.max(1, bodyBot - bodyTop)}
                rx={1}
                fill={up ? '#5EBE97' : '#0E3B2E'}
              />
            </g>
          )
        })}

        {visible.map((b) => {
          const top = y(Math.min(b.hi, hi))
          const h = Math.max(1, y(Math.max(b.lo, lo)) - top - 1)
          const above = b.lo >= price
          const v = above ? b.underwater : b.inProfit
          return (
            <rect
              key={b.lo}
              x={HIST_L}
              y={top}
              height={h}
              width={(v / maxUw) * (W - HIST_L - 4)}
              rx={1.5}
              fill={above ? '#2E7D5B' : '#D6F7E8'}
            />
          )
        })}
        <line x1={HIST_L - 1} x2={HIST_L - 1} y1={PAD_T} y2={H - PAD_B} stroke="var(--color-line)" />

        <line x1={0} x2={W} y1={y(price)} y2={y(price)} stroke="#071d16" strokeWidth={1.25} strokeDasharray="5 4" />
        <g transform={`translate(${PLOT_R - 4}, ${y(price)})`}>
          <rect x={-86} y={-11} width={90} height={22} rx={11} fill="#071d16" />
          <text x={-41} y={4} textAnchor="middle" className="fill-white text-[11px] font-medium tnum">{fmtPrice(price)}</text>
        </g>

        {buckets.length > 0 && <text x={HIST_L} y={H - 8} className="fill-night/45 text-[11px]">Supply by break-even</text>}
        <text x={6} y={H - 8} className="fill-night/45 text-[11px]">{rangeLabel(recent)}, 4h candles</text>

        {hoverY != null && <line x1={0} x2={W} y1={hoverY} y2={hoverY} stroke="#071d16" strokeOpacity={0.25} />}
      </svg>

      {hoverPrice != null && hoverY != null && (
        <div
          className="pointer-events-none absolute left-3 rounded-xl bg-night px-3 py-2 text-xs text-white shadow-lg"
          style={{ top: `calc(${(hoverY / H) * 100}% - 52px)` }}
        >
          <div className="font-medium tnum">{fmtPrice(hoverPrice)}</div>
          <div className="text-foam/80">
            {hoverBucket
              ? hoverPrice >= price
                ? `${fmtPct((hoverBucket.underwater / float) * 100, 2)} of float breaks even here`
                : `${fmtPct((hoverBucket.inProfit / float) * 100, 2)} of float bought here, now in profit`
              : 'No holders here'}
          </div>
        </div>
      )}
    </div>
  )
}

// From the candles' own timestamps, so a stale series can't read as recent.
function rangeLabel(cs: { time: number }[]): string {
  if (!cs.length) return 'No candles'
  const hours = Math.round((cs[cs.length - 1]!.time - cs[0]!.time) / 3600) + 4
  const span = hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`
  const end = cs[cs.length - 1]!.time * 1000
  const stale = Date.now() - end > 2 * 86_400_000
  return stale ? `${span} ending ${new Date(end).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : `Last ${span}`
}
