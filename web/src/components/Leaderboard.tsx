import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import type { LeaderRow } from '@/lib/api'
import { TokenAvatar } from '@/components/elements/ui'
import { fmtCompact, fmtPct, fmtUsd, cssPct } from '@/utils/num'
import { cnm } from '@/utils/style'

const PREVIEW = 10
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

type SortKey = 'distance' | 'size' | 'sell' | 'trades'

const sorters: Record<SortKey, (a: LeaderRow, b: LeaderRow) => number> = {
  distance: (a, b) => (a.nearestWall?.distancePct ?? 1e9) - (b.nearestWall?.distancePct ?? 1e9),
  size: (a, b) => (b.nearestWall?.pctFloat ?? -1) - (a.nearestWall?.pctFloat ?? -1),
  sell: (a, b) => (b.nearestSellUsd ?? -1) - (a.nearestSellUsd ?? -1),
  trades: (a, b) => b.tradeCount - a.tradeCount,
}

const cols: { key: SortKey; label: string; className: string }[] = [
  { key: 'distance', label: 'Nearest wall', className: 'w-[72px] sm:w-28' },
  { key: 'size', label: 'Wall size', className: 'w-[56px] sm:w-24' },
  { key: 'sell', label: 'Likely sold', className: 'hidden w-28 sm:block' },
  { key: 'trades', label: 'Trades', className: 'hidden w-20 md:block' },
]

export default function Leaderboard({ rows }: { rows: LeaderRow[] }) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortKey>('sell')
  const [all, setAll] = useState(false)

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows
      .filter((r) => !needle || [r.symbol, r.name, r.mint].some((s) => s?.toLowerCase().includes(needle)))
      .sort(sorters[sort])
  }, [rows, q, sort])

  return (
    <div>
      <label className="mb-4 flex h-12 items-center gap-2 rounded-full bg-wash px-5 focus-within:ring-2 focus-within:ring-mint/60">
        <Search className="size-4 text-faint" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search, or paste any Solana mint"
          className="h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          aria-label="Search tokens"
        />
      </label>

      <div className="flex items-center gap-2 px-2 pb-2 text-xs text-faint sm:gap-3 sm:px-4">
        <span className="flex-1">Token</span>
        {cols.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setSort(c.key)}
            className={cnm('text-right transition-colors hover:text-night', c.className, sort === c.key && 'font-medium text-emerald')}
          >
            {c.label}
          </button>
        ))}
        <span className="w-4" />
      </div>

      <ul className="space-y-1.5">
        {(all || q ? list : list.slice(0, PREVIEW)).map((r) => (
          <li key={r.mint}>
            <Link
              to="/token/$mint"
              params={{ mint: r.mint }}
              className="group flex items-center gap-2 rounded-2xl px-2 py-3 transition-colors hover:bg-wash sm:gap-3 sm:px-4"
            >
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <TokenAvatar src={r.imageUrl} symbol={r.symbol} />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-night">{r.symbol ?? r.mint.slice(0, 6)}</span>
                  <span className="block truncate text-sm text-faint">{context(r) || r.name}</span>
                </span>
              </span>
              <span className="w-[72px] text-right tnum sm:w-28">
                {r.nearestWall ? (
                  r.nearestWall.distancePct < 0.5 ? (
                    <span className="rounded-full bg-foam px-2 py-0.5 text-[12px] font-medium whitespace-nowrap text-forest sm:text-[13px]">at price</span>
                  ) : (
                    <span className="text-night">+{fmtPct(r.nearestWall.distancePct)}</span>
                  )
                ) : (
                  <span className="text-faint">{r.historyComplete ? 'none near' : 'pending'}</span>
                )}
              </span>
              <span className="w-[56px] text-right tnum sm:w-24">
                {r.nearestWall ? (
                  <span className="inline-flex items-center justify-end gap-2">
                    <span className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-line lg:block">
                      <span className="block h-full rounded-full bg-mint" style={{ width: cssPct(Math.min(100, r.nearestWall.pctFloat * 2)) }} />
                    </span>
                    {fmtPct(r.nearestWall.pctFloat)}
                  </span>
                ) : (
                  <span className="text-faint">–</span>
                )}
              </span>
              <span className="hidden w-28 text-right text-night tnum sm:block" title="Dollars likely sold within 4 hours if price reaches the nearest wall">
                {fmtUsd(r.nearestSellUsd)}
              </span>
              <span className="hidden w-20 text-right text-muted tnum md:block">{fmtCompact(r.tradeCount)}</span>
              <ChevronRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-night" />
            </Link>
          </li>
        ))}
        {!list.length &&
          (MINT.test(q.trim()) ? (
            <li>
              <Link
                to="/token/$mint"
                params={{ mint: q.trim() }}
                className="flex items-center justify-between gap-4 rounded-2xl bg-foam/60 px-5 py-4 text-forest transition-colors hover:bg-foam"
              >
                <span>
                  <span className="block font-medium">Look up this token</span>
                  <span className="block font-mono text-xs text-forest/70">{q.trim()}</span>
                </span>
                <ChevronRight className="size-4" />
              </Link>
            </li>
          ) : (
            <li className="rounded-2xl bg-wash px-4 py-8 text-center text-muted">No token matches “{q}”. Paste any Solana mint address to look it up.</li>
          ))}
      </ul>
      {!all && !q && list.length > PREVIEW && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-4 h-11 w-full rounded-full bg-wash text-sm font-medium text-forest transition-colors hover:bg-foam/70"
        >
          Show all {list.length} tokens
        </button>
      )}
    </div>
  )
}

const LAUNCHPADS: Record<string, string> = { pumpswap: 'pump.fun', 'pump-fun': 'pump.fun', meteora: 'Meteora', 'meteora-damm-v2': 'Meteora', raydium: 'Raydium', 'raydium-launchlab': 'LaunchLab' }

// "pump.fun · 3 weeks old · 8.1K holders": anchors an unfamiliar ticker.
function context(r: LeaderRow): string {
  const parts: string[] = []
  if (r.launchpad) parts.push(LAUNCHPADS[r.launchpad] ?? r.launchpad)
  if (r.firstPoolAt) {
    const days = Math.max(0, Math.floor((Date.now() - new Date(r.firstPoolAt).getTime()) / 86_400_000))
    parts.push(days < 14 ? `${days}d old` : days < 60 ? `${Math.round(days / 7)} weeks old` : `${Math.round(days / 30)} months old`)
  }
  if (r.holderCount) parts.push(`${fmtCompact(r.holderCount)} holders`)
  return parts.join(' · ')
}
