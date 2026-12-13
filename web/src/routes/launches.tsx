import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Card, Container, Eyebrow, H2, TokenAvatar } from '@/components/elements/ui'
import { geckoPoolUrl } from '@/lib/api'
import type { LaunchStats } from '@/lib/api'
import { healthQuery, launchStatsQuery, launchesQuery } from '@/lib/queries'
import { shortAddr } from '@/utils/num'

export const Route = createFileRoute('/launches')({
  loader: async ({ context }) => {
    await Promise.allSettled([
      context.queryClient.ensureQueryData(launchesQuery),
      context.queryClient.ensureQueryData(launchStatsQuery),
      context.queryClient.ensureQueryData(healthQuery),
    ])
  },
  head: () => ({
    meta: [
      { title: 'Just graduated | Break-Even Walls' },
      {
        name: 'description',
        content: 'Solana tokens that just graduated from a launchpad to a DEX, live from the CoinGecko stream. Open any of them to see where its first holders break even.',
      },
    ],
  }),
  component: Launches,
})

