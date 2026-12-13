import { createFileRoute, notFound } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import WallChart from '@/components/charts/WallChart'
import { LogoMark } from '@/components/brand/Logo'
import { TokenAvatar } from '@/components/elements/ui'
import { ApiError } from '@/lib/api'
import { fullWallsQuery, ohlcvQuery, tokenQuery } from '@/lib/queries'
import { fmtPct, fmtPrice } from '@/utils/num'

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

// Chrome-free chart for iframes in articles and dashboards. Only full reconstructions are embeddable.
export const Route = createFileRoute('/embed/$mint')({
  beforeLoad: ({ params }) => {
    if (!BASE58.test(params.mint)) throw notFound()
  },
  loader: async ({ context, params }) => {
    try {
      // Sequential: an unknown mint stops at the snapshot 404 before any token lookup spends credits.
      await context.queryClient.ensureQueryData(fullWallsQuery(params.mint))
      await context.queryClient.ensureQueryData(tokenQuery(params.mint))
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) throw notFound()
      throw err
    }
  },
  head: () => ({ meta: [{ title: 'Break-even walls' }, { name: 'robots', content: 'noindex' }] }),
  component: Embed,
})

