import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import AnimateComponent from '@/components/elements/AnimateComponent'
import { Card, Container, Eyebrow, H2, buttonClass } from '@/components/elements/ui'
import { LogoMark } from '@/components/brand/Logo'
import Leaderboard from '@/components/Leaderboard'
import Attribution from '@/components/Attribution'
import { PlaceboBars } from '@/components/charts/StudyCharts'
import { healthQuery, leaderboardQuery, studyQuery, useGraduatesLive } from '@/lib/queries'
import { fmtCompact, fmtDate, fmtLift, fmtPct, fmtUsd, fmtX } from '@/utils/num'
import { CaseCard } from '@/components/CaseFiles'
import { cnm } from '@/utils/style'

export const Route = createFileRoute('/')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(leaderboardQuery),
      context.queryClient.ensureQueryData(studyQuery),
      context.queryClient.ensureQueryData(healthQuery).catch(() => null),
    ]),
  component: HomePage,
})

const stickers = [
  { src: '/art/brick.svg', className: 'left-[4%] top-[34%] w-24', r: '-8deg', d: '0s' },
  { src: '/art/coin.svg', className: 'left-[15%] top-[12%] w-16', r: '12deg', d: '1.2s' },
  { src: '/art/magnifier.svg', className: 'left-[18%] top-[56%] w-16', r: '-14deg', d: '2.1s' },
  { src: '/art/wall.svg', className: 'right-[5%] top-[38%] w-24', r: '6deg', d: '0.6s' },
  { src: '/art/chart.svg', className: 'right-[16%] top-[10%] w-20', r: '-6deg', d: '1.8s' },
  { src: '/art/arrow.svg', className: 'right-[18%] top-[62%] w-14', r: '18deg', d: '2.6s' },
]

function HomePage() {
  const { data: rows = [] } = useQuery(leaderboardQuery)
  const { data: study } = useQuery(studyQuery)
  const excess = study?.excessOverPlacebo
  const health = useQuery(healthQuery).data
  const graduatesLive = useGraduatesLive()
  // Without a paid key the walls stop refreshing; say so instead of claiming daily updates.
  const wallsAt = rows.reduce<string | null>((m, r) => (r.snapshotAt && (!m || r.snapshotAt > m) ? r.snapshotAt : m), null)
  const freshness =
    health && health.apiTier !== 'pro' && wallsAt
      ? `Built for Solana’s long tail · walls as of ${new Date(wallsAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}, prices live`
      : 'Built for Solana’s long tail, updated daily'

  return (
    <>
      <section className="relative overflow-hidden pt-36 pb-20 md:pt-44 md:pb-28">
        <div aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
          <div className="absolute left-[2%] top-[18%] size-48 rounded-full bg-wash" />
          <div className="absolute right-[3%] top-[26%] size-56 rounded-full bg-wash" />
          <div className="absolute left-[24%] top-[70%] size-4 rounded-full bg-mint" />
          <div className="absolute right-[27%] top-[22%] size-3 rounded-full bg-sun" />
          <div className="absolute right-[12%] top-[78%] size-5 rounded-full bg-foam" />
          {stickers.map((s) => (
            <img
              key={s.src}
              src={s.src}
              alt=""
              className={cnm('animate-float absolute drop-shadow-sm', s.className)}
              style={{ ['--r' as string]: s.r, animationDelay: s.d }}
            />
          ))}
        </div>

        <Container className="relative text-center">
          <AnimateComponent entry="fadeInUp">
            <span className="mb-6 inline-flex items-center gap-2 rounded-full bg-wash px-3 py-1.5 text-[13px] font-medium text-forest">
              <LogoMark className="h-4" /> {freshness}
            </span>
            <h1 className="mx-auto max-w-[760px] text-[46px] leading-[1.02] font-semibold tracking-[-0.045em] text-balance md:text-[72px]">
              See where holders are waiting to break even.
            </h1>
            <p className="mx-auto mt-5 max-w-[540px] text-[17px] leading-relaxed text-muted md:text-lg">
              We replay every trade to find what each wallet paid. Supply piles up where people bought, and when price climbs back there, a lot of them sell.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link to="/" hash="tokens" className={buttonClass('primary')}>Find a wall</Link>
              <Link to="/study" className={buttonClass('soft')}>Read the study</Link>
            </div>
          </AnimateComponent>
        </Container>
      </section>

      {study && excess && (
        <Container>
          <AnimateComponent onScroll entry="fadeInUp">
            <div className="grid grid-cols-2 gap-y-8 border-y border-line py-10 md:grid-cols-4">
              {study.supplySold?.ratio ? (
                <Stat value={fmtX(study.supplySold.ratio, 1)} label="Faster selling back at even" accent />
              ) : (
                <Stat value={fmtLift(excess.ratio)} label="More selling at break-even" accent />
              )}
              <Stat value={String(study.tokens)} label="Tokens in the study" />
              <Stat value={fmtCompact(study.wallets)} label="Holder positions followed" />
              <Stat value={fmtCompact(study.touches)} label="Times price hit a cost basis" />
            </div>
          </AnimateComponent>
        </Container>
      )}

      <Container className="mt-24">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { art: '/art/brick.svg', title: 'Rebuilt from every trade', body: 'Each wallet’s average cost comes from its own buys and sells, checked against CoinGecko’s top traders.' },
            { art: '/art/chart.svg', title: 'Measured, not assumed', body: 'We test whether holders really sell at break-even, against fake levels, with confidence intervals.' },
            { art: '/art/coin.svg', title: 'Checkable by anyone', body: 'Every snapshot is hashed and recorded on Solana, so the numbers can’t quietly change later.' },
          ].map((c, i) => (
            <AnimateComponent key={c.title} onScroll entry="fadeInUp" delay={i * 80}>
              <Card className="h-full">
                <div className="mb-8 grid h-36 place-items-center rounded-2xl bg-white">
                  <img src={c.art} alt="" className="h-24 w-auto" />
                </div>
                <h3 className="text-[17px] font-semibold tracking-[-0.02em]">{c.title}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{c.body}</p>
              </Card>
            </AnimateComponent>
          ))}
        </div>
      </Container>

      <Container className="mt-28 scroll-mt-24" >
        <section id="tokens" className="scroll-mt-28">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <Eyebrow>Walls</Eyebrow>
              <H2>Where supply is waiting.</H2>
              <p className="mt-3 max-w-[520px] text-[15px] text-muted">
                A wall is a price band where a big share of holders would get their money back. Pick a token to see its walls on the chart.
              </p>
            </div>
          </div>
          <Leaderboard rows={rows} />
          <Attribution className="mt-4 px-4" />
        </section>
      </Container>

      {study && excess && (
        <section className="mx-3 mt-28 overflow-hidden rounded-[32px] bg-night text-white md:mx-5">
          <Container className="grid gap-12 py-20 md:grid-cols-2 md:py-24">
            <div>
              <Eyebrow dark>The finding</Eyebrow>
              {study.supplySold ? (
                <>
                  <H2 className="text-white">
                    Back to even, holders sell <span className="text-mint">{fmtX(study.supplySold.ratio, 1)}</span> as fast.
                  </H2>
                  <p className="mt-5 text-[17px] leading-relaxed text-white">
                    When price gets back to what they paid, holders sell {fmtPct(study.supplySold.touch * 100)} of their tokens within 4 hours, against{' '}
                    {fmtPct(study.supplySold.under * 100)} when it stays just below.
                  </p>
                </>
              ) : (
                <H2 className="text-white">
                  Holders sell <span className="text-mint">{Math.round(((excess.ratio ?? 1) - 1) * 100)}%</span> more when they’re back to even.
                </H2>
              )}
              <p className="mt-4 text-[15px] leading-relaxed text-foam/70">
                Holders sell more as any losing position recovers, so we also test a fake level 20% below each holder’s cost. The real break-even still shows
                {` ${Math.round(((excess.ratio ?? 1) - 1) * 100)}%`} more selling (95% CI {fmtLift(excess.ci?.[0])} to {fmtLift(excess.ci?.[1])}), and {excess.tokensAbove1} of {study.tokens} tokens point the same way.
              </p>
              <Link to="/study" className={buttonClass('mint', 'mt-8')}>See the method</Link>
            </div>
            <div className="self-center rounded-3xl bg-forest/60 p-6 md:p-8">
              <PlaceboBars real={study.ratio} down20={study.placebo.down20} up25={study.placebo.up25} dark />
            </div>
          </Container>
        </section>
      )}

      {study?.wallTest && (
        <Container className="mt-28">
          <div className="grid items-center gap-10 md:grid-cols-[1fr_1.1fr]">
            <div className="grid h-full min-h-56 place-items-center rounded-3xl bg-wash p-8">
              <div className="flex items-end gap-10">
                <RateBar label="Walls" rate={study.wallTest.wall.rate} />
                <RateBar label="Quiet levels" rate={study.wallTest.thin.rate} muted />
              </div>
            </div>
            <div>
              <Eyebrow>What we got wrong</Eyebrow>
              <H2>Walls don’t stop price.</H2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">
                We expected price to bounce off walls. So we replayed {study.wallTest.tokens} tokens day by day, using only what was known at the time. Price got turned back at
                {` ${(study.wallTest.wall.rate * 100).toFixed(0)}%`} of the walls it reached and {(study.wallTest.thin.rate * 100).toFixed(0)}% of quiet levels. That’s no difference
                ({fmtX(study.wallTest.ratio)}). A wall tells you where sellers are waiting. It isn’t a ceiling.
              </p>
            </div>
          </div>
        </Container>
      )}

      {study?.featuredCase && (
        <Container className="mt-28">
          <div className="grid items-center gap-10 md:grid-cols-[1fr_1.1fr]">
            <div>
              <Eyebrow>A real one</Eyebrow>
              <H2>
                {fmtDate(study.featuredCase.case.touchedAt)}: ${study.featuredCase.symbol ?? 'token'} ran into {fmtPct(study.featuredCase.case.pctFloat)} of its float.
              </H2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">
                {fmtCompact(study.featuredCase.case.holders)} holders were sitting at their break-even. When price arrived, {fmtCompact(study.featuredCase.case.sellers)} of them sold{' '}
                {fmtUsd(study.featuredCase.case.usdSold)} within 4 hours. Every token page replays its biggest moments like this one, and shows the dollars each wall is
                likely to sell next time.
              </p>
              <Link to="/token/$mint" params={{ mint: study.featuredCase.mint }} className={buttonClass('primary', 'mt-8')}>
                Open ${study.featuredCase.symbol ?? 'token'}
              </Link>
            </div>
            <CaseCard c={study.featuredCase.case} baseline={study.featuredCase.baseline} />
          </div>
        </Container>
      )}

      <section className="mt-28 bg-wash py-20">
        <Container>
          <div className="grid gap-x-16 gap-y-12 md:grid-cols-2">
            {[
              ['Every trade', 'Full trade history for each token from CoinGecko’s on-chain API, split into windows small enough to never time out.'],
              ['Real balances', 'Current holder balances read straight from Solana, so the walls describe who holds the token today.'],
              ['Transfers handled', 'When tokens move between wallets, the receiver inherits a cost basis instead of looking like a free buy.'],
              ['Validated', 'Our rebuilt positions are compared with CoinGecko’s top traders. Tokens that don’t match are left out of the study.'],
              ['Live tape', 'A WebSocket feed flags sells that land within 5% of the seller’s own break-even, as they happen.'],
              ['Proof on Solana', 'Each snapshot and weekly report is hashed and attested with the Solana Attestation Service.'],
              ['Fresh graduates', 'Tokens leaving their launchpad stream in from CoinGecko. Open one and its walls are rebuilt from the very first trade.', graduatesLive ? '/launches' : ''],
              ['Holder history', 'Holder counts over time from CoinGecko sit next to the walls, so you can see who stayed.'],
            ].map(([t, b, href]) => (
              <div key={t}>
                <p className="mb-2 text-[13px] font-medium text-emerald">{t}</p>
                <p className="text-[15px] leading-relaxed text-night/80">
                  {b}
                  {href && (
                    <>
                      {' '}
                      <Link to={href} className="font-medium text-forest underline-offset-2 hover:underline">
                        See the latest
                      </Link>
                    </>
                  )}
                </p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <Container className="mt-28">
        <H2 className="mb-8">Questions</H2>
        <div className="divide-y divide-line border-y border-line">
          {faq.map(([q, a]) => (
            <details key={q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-medium">
                {q}
                <Plus className="size-5 shrink-0 text-faint transition-transform group-open:rotate-45" />
              </summary>
              <p className="mt-3 max-w-[720px] text-[15px] leading-relaxed text-muted">{a}</p>
            </details>
          ))}
        </div>
      </Container>
    </>
  )
}

const faq = [
  ['What is a break-even wall?', 'Every holder has a price at which they’d get their money back. When lots of supply shares roughly the same break-even, that band becomes a wall: a place where many people are waiting to sell without a loss.'],
  ['How do you know what each wallet paid?', 'We replay the token’s full trade history and keep a running average cost per wallet. For wallets we can’t see trading, we fall back to CoinGecko’s wallet trades and PnL data, and we say which source each number came from.'],
  ['Do walls predict where price will stop?', 'No, and we checked. In our backtest, price was turned back at walls about as often as at quiet levels. What walls do show is where selling pressure is likely to show up.'],
  ['Can I check the numbers?', 'Yes. Every snapshot has a SHA-256 hash recorded with the Solana Attestation Service. The study page links each one to Solana Explorer, and the API recomputes the hash on request.'],
  ['Is this financial advice?', 'No. It’s research on how holders behave. Use it to understand a chart, not as a signal to trade.'],
] as const

function Stat({ value, label, accent }: { value: string; label: string; accent?: boolean }) {
  return (
    <div className="text-center">
      <div className={cnm('font-display text-[36px] font-semibold tracking-[-0.04em] tnum md:text-[44px]', accent ? 'text-emerald' : 'text-night')}>{value}</div>
      <div className="mt-1 text-sm text-muted">{label}</div>
    </div>
  )
}

function RateBar({ label, rate, muted }: { label: string; rate: number; muted?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <span className="font-display text-2xl font-semibold tracking-[-0.03em] tnum">{(rate * 100).toFixed(0)}%</span>
      <div className="flex h-40 w-16 items-end overflow-hidden rounded-2xl bg-white">
        <div className={cnm('w-full rounded-2xl', muted ? 'bg-pine/25' : 'bg-mint')} style={{ height: `${rate * 100}%` }} />
      </div>
      <span className="text-sm text-muted">{label}</span>
    </div>
  )
}
