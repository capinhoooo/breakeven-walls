import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react'
import WallChart from '@/components/charts/WallChart'
import SwipeFrame from '@/components/charts/SwipeFrame'
import NotRebuilt from '@/components/NotRebuilt'
import LiveTape from '@/components/LiveTape'
import Attribution from '@/components/Attribution'
import SourcesPanel from '@/components/SourcesPanel'
import EmbedButton from '@/components/EmbedButton'
import RebuildPanel from '@/components/RebuildPanel'
import HoldersCard from '@/components/charts/HoldersCard'
import CaseFiles from '@/components/CaseFiles'
import {
  Card,
  Container,
  TokenAvatar,
  buttonClass,
} from '@/components/elements/ui'
import { ApiError, api, blinkUrl, explorerAccount, ogCardUrl } from '@/lib/api'
import type { WallsSnapshot } from '@/lib/api'
import { ohlcvQuery, tokenQuery, verifyQuery, wallsQuery } from '@/lib/queries'
import {
  fmtCompact,
  fmtDate,
  fmtPct,
  fmtPrice,
  fmtUsd,
  fmtX,
  shortAddr,
  cssPct,
} from '@/utils/num'
import { cnm } from '@/utils/style'

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

export const Route = createFileRoute('/token/$mint')({
  beforeLoad: ({ params }) => {
    if (!BASE58.test(params.mint)) throw notFound()
  },
  loader: async ({ context, params }) => {
    try {
      const [snap, info] = await Promise.all([
        context.queryClient.ensureQueryData(wallsQuery(params.mint)),
        context.queryClient.ensureQueryData(tokenQuery(params.mint)),
      ])
      const wall = snap.distribution.walls[0]
      return {
        symbol: info.token?.symbol ?? null,
        mode: snap.mode,
        wall: wall ? { pct: wall.pctFloat, dist: wall.distancePct } : null,
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) throw notFound()
      // A copy running without a CoinGecko key only has the recorded tokens.
      if (err instanceof ApiError && err.code === 'READ_ONLY') throw notFound({ data: { readOnly: true, mint: params.mint } })
      throw err
    }
  },
  head: ({ loaderData, params }) => {
    const name = loaderData?.symbol
      ? `$${loaderData.symbol}`
      : shortAddr(params.mint)
    const title = `${name} break-even walls · Break-Even Walls`
    const w = loaderData?.wall
    const description = w
      ? `${fmtPct(w.pct)} of ${name}’s float breaks even ${w.dist < 0.5 ? 'right at the current price' : `${fmtPct(w.dist)} above price`}. Rebuilt from every trade on Solana.`
      : `Where ${name} holders get their money back, rebuilt from on-chain trades.`
    const meta = [
      { title },
      { name: 'description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { name: 'twitter:card', content: 'summary_large_image' },
    ]
    // The share card is drawn from the full reconstruction only.
    if (loaderData?.mode === 'full')
      meta.push(
        { property: 'og:image', content: ogCardUrl(params.mint) },
        { name: 'twitter:image', content: ogCardUrl(params.mint) },
      )
    return { meta }
  },
  notFoundComponent: NoSnapshot,
  component: TokenPage,
})

