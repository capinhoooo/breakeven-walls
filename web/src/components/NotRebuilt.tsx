import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Card, Container, TokenAvatar, buttonClass } from '@/components/elements/ui'
import WallChart from '@/components/charts/WallChart'
import SwipeFrame from '@/components/charts/SwipeFrame'
import { leaderboardQuery, ohlcvQuery, tokenQuery } from '@/lib/queries'
import { fmtPct, fmtPrice, fmtUsd, shortAddr } from '@/utils/num'

/**
 * A token we have not rebuilt, on a copy without a paid CoinGecko key. Walls need the paid trade history,
 * but live price and activity are public, so show those and point to tokens that do have walls.
 */
export default function NotRebuilt({ mint }: { mint: string }) {
  const info = useQuery({ ...tokenQuery(mint), retry: false })
  const candles = useQuery({ ...ohlcvQuery(mint), retry: false })
  const board = useQuery(leaderboardQuery)
  const t = info.data?.token
  const last = candles.data?.candles.at(-1)?.close ?? null
  const name = t?.symbol ? `$${t.symbol}` : shortAddr(mint)
  const picks = (board.data ?? [])
    // Biggest likely selling among walls within 25% of the live price.
    .filter((r) => r.historyComplete && r.nearestWall && r.nearestWall.distancePct <= 25 && r.nearestSellUsd)
    .sort((a, b) => b.nearestSellUsd! - a.nearestSellUsd!)
    .slice(0, 4)

  return (
    <Container wide className="pt-28 pb-20 md:pt-32">
      <div className="flex items-center gap-4">
        <TokenAvatar src={t?.imageUrl ?? null} symbol={t?.symbol ?? null} size={56} />
        <div>
          <h1 className="text-[34px] leading-none font-semibold tracking-[-0.04em] md:text-[44px]">{t?.symbol ?? shortAddr(mint)}</h1>
          <p className="mt-1.5 text-sm text-muted">
            {t?.name ?? 'Solana token'}
            {last !== null && (
              <>
                {' '}· <span className="tnum">{fmtPrice(last)}</span>
              </>
            )}
            {info.data?.activity?.h24?.traders != null && <> · {info.data.activity.h24.traders} wallets traded in 24h</>}
          </p>
        </div>
      </div>

      <Card className="mt-8">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">We haven’t rebuilt {name} yet</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Walls come from every trade since launch, which needs CoinGecko’s paid trade history. This copy runs without a key, so here you get the live
          price and activity, and full walls for the long-tail tokens we already rebuilt. With an Analyst key, any Solana token rebuilds in about a minute.
        </p>
        {candles.data && candles.data.candles.length > 1 && last !== null && (
          <div className="mt-6">
            <SwipeFrame>
              <WallChart candles={candles.data.candles} buckets={[]} walls={[]} price={last} float={0} />
            </SwipeFrame>
            <p className="mt-2 text-[11px] text-faint">Price live from CoinGecko. No walls: this token isn’t rebuilt yet.</p>
          </div>
        )}
      </Card>

      {picks.length > 0 && (
        <Card className="mt-4">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Rebuilt tokens with the most selling waiting near price</h2>
          <p className="mt-1 text-sm text-muted">Distances use the live price. Dollars are what holders are likely to sell within 4 hours if price gets there.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
            {picks.map((r) => (
              <Link
                key={r.mint}
                to="/token/$mint"
                params={{ mint: r.mint }}
                className="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-line transition-colors hover:ring-mint"
              >
                <TokenAvatar src={r.imageUrl} symbol={r.symbol} size={36} />
                <div className="min-w-0">
                  <p className="truncate font-medium">${r.symbol ?? shortAddr(r.mint)}</p>
                  <p className="text-sm text-muted tnum">
                    {r.nearestWall!.distancePct < 0.5 ? 'In a wall now' : `+${fmtPct(r.nearestWall!.distancePct)} to a wall`}, ~{fmtUsd(r.nearestSellUsd)} likely sold
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <div className="mt-8 text-center">
        <Link to="/" hash="tokens" className={buttonClass('primary')}>
          Browse all rebuilt tokens
        </Link>
      </div>
    </Container>
  )
}
