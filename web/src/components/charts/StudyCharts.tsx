import type { ScheduleBin } from '@/lib/api'
import { fmtX, cssPct } from '@/utils/num'
import { cnm } from '@/utils/style'

/** Real break-even vs the two fake levels: how much more often holders sold when price reached each. */
export function PlaceboBars({ real, down20, up25, dark }: { real: number; down20: number | null; up25: number | null; dark?: boolean }) {
  const rows = [
    { label: 'A fake level 25% above cost', v: up25, tone: 'faint' },
    { label: 'A fake level 20% below cost', v: down20, tone: 'mid' },
    { label: 'Their real break-even', v: real, tone: 'hero' },
  ] as const
  const max = Math.max(...rows.map((r) => r.v ?? 0), 1) * 1.08
  return (
    <div className="space-y-4">
      {rows.map((r) => (
        <div key={r.label}>
          <div className={cnm('mb-1.5 flex justify-between text-sm', dark ? 'text-foam/75' : 'text-muted')}>
            <span>{r.label}</span>
            <span className={cnm('font-medium tnum', dark ? 'text-white' : 'text-night')}>{fmtX(r.v)}</span>
          </div>
          <div className={cnm('relative h-3 rounded-full', dark ? 'bg-white/8' : 'bg-wash')}>
            <div
              className={cnm(
                'h-full rounded-full transition-[width] duration-700',
                r.tone === 'hero' ? 'bg-mint' : r.tone === 'mid' ? 'bg-emerald/70' : dark ? 'bg-white/25' : 'bg-pine/25',
              )}
              style={{ width: cssPct(((r.v ?? 0) / max) * 100) }}
            />
            <div className={cnm('absolute inset-y-[-4px] w-px', dark ? 'bg-white/40' : 'bg-night/30')} style={{ left: cssPct((1 / max) * 100) }} />
          </div>
        </div>
      ))}
      <p className={cnm('text-xs', dark ? 'text-foam/55' : 'text-faint')}>
        Each bar compares selling in 4-hour periods that touched the level with periods that stayed within 25% below it. The line marks 1x, no difference.
      </p>
    </div>
  )
}

/** Sell rate by distance to break-even, in 1% bins. */
export function ScheduleChart({ schedule }: { schedule: ScheduleBin[] }) {
  const rows = schedule.filter((b) => b.sellRate != null)
  const max = Math.max(...rows.map((b) => b.sellRate))
  const min = Math.min(...rows.map((b) => b.sellRate))
  const floor = min * 0.85
  return (
    <div>
      <div className="flex h-44 items-end gap-[3px]">
        {rows.map((b) => (
          <div key={b.binPct} className="group relative flex h-full flex-1 items-end">
            <div
              className={cnm('w-full rounded-t-md transition-colors', b.binPct >= 0 ? 'bg-mint group-hover:bg-emerald' : 'bg-pine/20 group-hover:bg-pine/40')}
              style={{ height: `${((b.sellRate - floor) / (max - floor)) * 100}%` }}
            />
            <div className="pointer-events-none absolute -top-9 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-night px-2 py-1 text-[11px] text-white group-hover:block">
              {b.binPct >= 0 ? '+' : ''}{b.binPct}%: {(b.sellRate * 100).toFixed(2)}% sold
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-faint tnum">
        <span>10% below cost</span>
        <span className="font-medium text-emerald">break-even</span>
        <span>10% above</span>
      </div>
    </div>
  )
}
