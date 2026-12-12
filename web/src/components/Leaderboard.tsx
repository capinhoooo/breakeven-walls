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

