import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Radio } from 'lucide-react'
import { api, liveStreamUrl } from '@/lib/api'
import type { TapeEvent, TapeKind, TapeStats } from '@/lib/api'
import { Card } from '@/components/elements/ui'
import { fmtCompact, fmtPct, fmtPrice, shortAddr } from '@/utils/num'
import { cnm } from '@/utils/style'

const MAX_ROWS = 24
// The stream can replay a pool's last trade on subscribe, so keep rows in trade-time order.
const byTime = (a: TapeEvent, b: TapeEvent) => Date.parse(b.at) - Date.parse(a.at)

const kinds: Record<TapeKind, { label: string; className: string }> = {
  breakeven_exit: { label: 'Sold at break-even', className: 'bg-mint text-night' },
  loss_exit: { label: 'Sold at a loss', className: 'bg-coral/15 text-coral' },
  profit_exit: { label: 'Sold in profit', className: 'bg-foam text-forest' },
  untracked_sell: { label: 'Sold, cost unknown', className: 'bg-line text-night/60' },
  buy: { label: 'Bought', className: 'bg-wash text-night/60' },
}

/** Live trades for tokens on the tape, each sell tagged against the seller's own break-even. */
export default function LiveTape({ mint }: { mint: string }) {
  const initial = useQuery({ queryKey: ['live', mint], queryFn: () => api.liveToken(mint), retry: false })
  const [rows, setRows] = useState<TapeEvent[]>([])
  const [stats, setStats] = useState<TapeStats | null>(null)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!initial.data) return
    setRows([...initial.data.recent].sort(byTime).slice(0, MAX_ROWS))
    setStats(initial.data.stats)
    const es = new EventSource(liveStreamUrl(mint))
    es.onopen = () => setConnected(true)
    es.onerror = () => setConnected(false)
    es.addEventListener('trade', (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as TapeEvent
      setRows((r) => [ev, ...r].sort(byTime).slice(0, MAX_ROWS))
      setStats((s) =>
        s && {
          ...s,
          buys: s.buys + (ev.kind === 'buy' ? 1 : 0),
          sells: s.sells + (ev.kind === 'buy' ? 0 : 1),
          breakevenExits: s.breakevenExits + (ev.kind === 'breakeven_exit' ? 1 : 0),
          trackedSells: s.trackedSells + (ev.kind === 'buy' || ev.kind === 'untracked_sell' ? 0 : 1),
        },
      )
    })
    return () => es.close()
  }, [initial.data, mint])

  if (!initial.data) return null
  const share = stats && stats.trackedSells ? (stats.breakevenExits / stats.trackedSells) * 100 : null

  return (
    <Card className="mt-4 bg-white ring-1 ring-line">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
            <span className="relative flex size-2.5">
              {connected && <span className="absolute inline-flex size-full animate-ping rounded-full bg-mint opacity-70" />}
              <span className={cnm('relative inline-flex size-2.5 rounded-full', connected ? 'bg-mint' : 'bg-line')} />
            </span>
            Live tape
          </h2>
          <p className="mt-1 text-sm text-muted">Every trade as it lands. Sells within 5% of the seller’s own cost count as break-even exits.</p>
        </div>
        {stats && (
          <div className="flex gap-6 text-right">
            <Stat label="Break-even exits" value={String(stats.breakevenExits)} />
            <Stat label="Of tracked sells" value={fmtPct(share, 0)} />
          </div>
        )}
      </div>

      <ul className="mt-5 divide-y divide-line">
        {rows.length === 0 && (
          <li className="flex items-center gap-2 py-6 text-sm text-muted">
            <Radio className="size-4" /> Waiting for the next trade…
          </li>
        )}
        {rows.map((r) => (
          <li key={`${r.tx}-${r.wallet}-${r.kind}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 py-2.5 text-sm">
            <span className={cnm('rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', kinds[r.kind].className)}>{kinds[r.kind].label}</span>
            <span className="min-w-0 truncate text-muted">
              <span className="font-mono text-xs">{shortAddr(r.wallet)}</span>
              {r.basis != null && r.vsBasis != null && (
                <span className="ml-2">
                  paid {fmtPrice(r.basis)}, {r.vsBasis >= 0 ? '+' : ''}
                  {fmtPct(r.vsBasis * 100)}
                </span>
              )}
            </span>
            <span className="text-right tnum">
              {r.volumeUsd != null ? `$${fmtCompact(r.volumeUsd)}` : fmtCompact(r.qty)}
              <span className="ml-2 text-xs text-faint">{new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-display text-2xl font-semibold tracking-[-0.03em] tnum">{value}</p>
      <p className="text-xs text-faint">{label}</p>
    </div>
  )
}
