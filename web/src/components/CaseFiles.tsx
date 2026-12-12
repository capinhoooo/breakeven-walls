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

