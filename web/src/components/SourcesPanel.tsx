import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { TokenInfo, WallsSnapshot } from '@/lib/api'
import { Card } from '@/components/elements/ui'
import { fmtCompact, fmtDate, fmtPct } from '@/utils/num'
import { cnm } from '@/utils/style'

type Row = { what: string; from: 'coingecko' | 'solana' | 'ours'; how: string; proof?: string }

const badge = {
  coingecko: { label: 'CoinGecko API', className: 'bg-foam text-forest' },
  solana: { label: 'Solana', className: 'bg-night text-white' },
  ours: { label: 'Computed by us', className: 'bg-sun/50 text-night' },
}

const short = (path: string) => path.replace(/\/onchain\/(networks\/solana\/|simple\/networks\/solana\/)?/, '/').replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, ':addr')

/** X-ray: every number on the page, where it came from, and the hash of the response it was built on. */
export default function SourcesPanel({ snap, activity }: { snap: WallsSnapshot; activity: TokenInfo['activity'] }) {
  const [open, setOpen] = useState(false)
  const find = (part: string | RegExp) => snap.sources.filter((s) => (typeof part === 'string' ? s.path.includes(part) : part.test(s.path)))
  const proof = (part: string | RegExp) => {
    const hits = find(part)
    return hits.length ? `${hits.length > 1 ? `${hits.length} calls, ` : ''}sha256 ${hits[0]!.sha256.slice(0, 10)}… at ${fmtDate(hits[0]!.fetchedAt)}` : undefined
  }
  const full = snap.mode === 'full'
  const b = snap.basisSources

  const rows: Row[] = [
    { what: 'Price', from: 'coingecko', how: 'GET /simple/token_price', proof: proof('token_price') },
    full
      ? {
          what: 'What each wallet paid',
          from: 'coingecko',
          how: `GET /tokens/:addr/trades/range, every trade since launch (${fmtCompact(snap.tradeRange?.count)}), plus /wallets/:addr/transfers for tokens that moved between wallets`,
          proof: b ? `${fmtPct(b.trades * 100, 0)} of float priced from trades, ${fmtPct((b.transferAtMarket + b.transferInheritedFromSender) * 100, 0)} from transfers` : undefined,
        }
      : { what: 'What each wallet paid', from: 'coingecko', how: 'GET /tokens/:addr/top_holders and /top_traders, average buy price', proof: proof('top_holders') },
    ...(full ? [{ what: 'Who holds the token now', from: 'solana' as const, how: 'Every token account read from Solana RPC, reconciled to total supply' }] : []),
    { what: 'Pools and liquidity', from: 'coingecko', how: 'GET /tokens/:addr/pools', proof: proof(/\/tokens\/[^/]+\/pools$/) },
    { what: 'Price candles', from: 'coingecko', how: 'GET /tokens/:addr/ohlcv for the chart; /pools/:addr/ohlcv for the completeness check', proof: proof('ohlcv') },
    ...(activity?.h24?.traders != null
      ? [{ what: 'Wallets trading in 24h', from: 'coingecko' as const, how: 'unique_traders on the busiest pool, from /tokens/:addr/pools', proof: `sha256 ${activity.source.sha256.slice(0, 10)}…` }]
      : []),
    ...(full ? [{ what: 'Validation', from: 'coingecko' as const, how: 'Our positions checked against GET /tokens/:addr/top_traders', proof: proof('top_traders') }] : []),
    { what: 'Walls and underwater supply', from: 'ours', how: 'Supply grouped by what holders paid, relative to price' },
    ...(full ? [{ what: 'Sells at break-even, backtest', from: 'ours' as const, how: 'Mantel-Haenszel ratios over 4-hour periods, see the study' }] : []),
    ...(snap.attestation ? [{ what: 'The whole snapshot', from: 'solana' as const, how: 'SHA-256 attested with the Solana Attestation Service', proof: `sha256 ${snap.sha256.slice(0, 10)}…` }] : []),
  ]

  return (
    <Card className="mt-4">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-4 text-left" aria-expanded={open}>
        <span>
          <span className="block text-lg font-semibold tracking-[-0.02em]">Where every number comes from</span>
          <span className="block text-sm text-muted">Each CoinGecko response is hashed and stored with the snapshot.</span>
        </span>
        <ChevronDown className={cnm('size-5 shrink-0 text-faint transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="mt-5 divide-y divide-line">
          {rows.map((r) => (
            <div key={r.what} className="grid gap-2 py-3 text-sm md:grid-cols-[200px_130px_1fr]">
              <span className="font-medium">{r.what}</span>
              <span>
                <span className={cnm('rounded-full px-2 py-0.5 text-xs font-medium', badge[r.from].className)}>{badge[r.from].label}</span>
              </span>
              <span className="min-w-0 text-muted">
                <span className="font-mono text-[12.5px]">{short(r.how)}</span>
                {r.proof && <span className="block text-xs text-faint">{r.proof}</span>}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
