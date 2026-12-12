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

