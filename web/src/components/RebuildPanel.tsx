import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { api } from '@/lib/api'
import { tokenQuery, useGraduatesLive, wallsQuery } from '@/lib/queries'
import { Card, buttonClass } from '@/components/elements/ui'
import { fmtCompact } from '@/utils/num'

const POLL_MS = 15_000

/** For tokens we only have a quick view of: estimate a full rebuild and queue it. */
export default function RebuildPanel({ mint }: { mint: string }) {
  const qc = useQueryClient()
  const graduatesLive = useGraduatesLive()
  const estimate = useQuery({
    queryKey: ['estimate', mint],
    queryFn: () => api.estimate(mint),
    retry: false,
    staleTime: 10 * 60_000,
  })
  const info = useQuery({
    ...tokenQuery(mint),
    refetchInterval: (q) =>
      ['queued', 'running'].includes(q.state.data?.token?.backfillState ?? '')
        ? POLL_MS
        : false,
  })
  const queue = useMutation({
    mutationFn: () => api.reconstruct(mint),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: tokenQuery(mint).queryKey }),
  })

  const state = info.data?.token?.backfillState ?? queue.data?.state
  // The full snapshot lands a little after the backfill finishes, so keep checking until it does.
  const building = state === 'queued' || state === 'running' || state === 'done'
  useQuery({
    ...wallsQuery(mint),
    refetchInterval: (q) => (building && q.state.data?.mode !== 'full' ? POLL_MS : false),
  })

  const e = estimate.data
  const busy = building
  // Wait for the estimate so large caps never flash the rebuild offer first.
  if (estimate.isPending && !busy) return null

  // Large caps: tens of millions of trades, and top holders are exchanges and pools with no cost data.
  if (e && !e.allowed && !busy) {
    return (
      <Card className="mt-4 flex flex-wrap items-center justify-between gap-6 bg-forest text-white">
        <div className="max-w-[600px]">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Built for the long tail</h2>
          <p className="mt-1 text-sm text-foam/75">
            This token has about {fmtCompact(e.estTrades)} trades since launch, too many to replay on demand, and its largest holders are mostly
            exchanges and pools, which have no cost to break even on. Break-Even Walls is built for the long tail: young and mid-size Solana tokens
            that big analytics tools skip, where every holder’s cost can be rebuilt from every trade.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {graduatesLive && (
            <Link to="/launches" className={buttonClass('mint', 'h-11 px-5 text-sm')}>
              Just graduated
            </Link>
          )}
          <Link to="/" hash="tokens" className={buttonClass('ghost', 'h-11 px-5 text-sm')}>
            Tokens we track
          </Link>
        </div>
      </Card>
    )
  }

  return (
    <Card className="mt-4 flex flex-wrap items-center justify-between gap-6 bg-forest text-white">
      <div className="max-w-[560px]">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">
          Want the full picture?
        </h2>
        <p className="mt-1 text-sm text-foam/70">
          This quick view uses CoinGecko’s cost data for the top holders only. A
          full rebuild replays every trade since launch, measures how holders
          sell at break-even, and pins the result on Solana.
        </p>
        {e && (
          <p className="mt-3 text-sm text-foam/80 tnum">
            About {fmtCompact(e.estTrades)} trades over {e.ageDays <= 1 ? "about a day" : `${e.ageDays} days`}.{' '}
            {e.allowed
              ? 'Small enough to rebuild on demand.'
              : 'Too big for an on-demand rebuild, so we keep this one to the quick view.'}
          </p>
        )}
        {queue.isError && (
          <p className="mt-3 text-sm text-sun">{queue.error.message}</p>
        )}
      </div>
      {busy ? (
        <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-sm">
          <Loader2 className="size-4 animate-spin" />{' '}
          {state === 'queued'
            ? 'Queued, starting soon'
            : 'Rebuilding from every trade…'}
        </span>
      ) : e && !e.allowed ? null : (
        <button
          type="button"
          disabled={!e?.allowed || queue.isPending}
          onClick={() => queue.mutate()}
          className={buttonClass(
            'mint',
            'disabled:cursor-not-allowed disabled:opacity-50',
          )}
        >
          {queue.isPending ? 'Queuing…' : 'Rebuild from every trade'}
        </button>
      )}
    </Card>
  )
}
