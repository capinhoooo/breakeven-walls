import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import AnimateComponent from '@/components/elements/AnimateComponent'
import { Card, Container, Eyebrow, H2, buttonClass } from '@/components/elements/ui'
import { PlaceboBars, ScheduleChart } from '@/components/charts/StudyCharts'
import Attribution from '@/components/Attribution'
import { explorerAccount, explorerTx } from '@/lib/api'
import type { Ci, Study } from '@/lib/api'
import { reportQuery, studyQuery } from '@/lib/queries'
import { fmtCompact, fmtLift, fmtPct, fmtX, shortAddr, cssPct } from '@/utils/num'
import { cnm } from '@/utils/style'

export const Route = createFileRoute('/study')({
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(studyQuery), context.queryClient.ensureQueryData(reportQuery)]),
  head: () => ({ meta: [{ title: 'The study · Break-Even Walls' }] }),
  component: StudyPage,
})

const spansOne = (ci: Ci) => !!ci && ci[0] <= 1 && ci[1] >= 1

function StudyPage() {
  const { data: s } = useQuery(studyQuery)
  const { data: report } = useQuery(reportQuery)
  if (!s) return null
  const ex = s.excessOverPlacebo
  const jump = s.jumpAtBreakEven

  return (
    <>
      <Container className="pt-36 text-center md:pt-44">
        <AnimateComponent entry="fadeInUp">
          <Eyebrow>The study · {report?.week}</Eyebrow>
          <h1 className="mx-auto max-w-[760px] text-[42px] leading-[1.04] font-semibold tracking-[-0.045em] text-balance md:text-[64px]">
            Do holders really sell when they get their money back?
          </h1>
          <p className="mx-auto mt-5 max-w-[560px] text-[17px] leading-relaxed text-muted">
            We followed {fmtCompact(s.wallets)} holder positions across {s.tokens} Solana tokens and counted what they did each time price came back to what they paid.
          </p>
        </AnimateComponent>
      </Container>

      <Container className="mt-16">
        <div className="grid gap-4 md:grid-cols-3">
          <Result
            tag="Yes"
            value={fmtLift(ex.ratio)}
            title="More selling at break-even"
            body={`Compared with a fake level 20% lower. 95% CI ${fmtLift(ex.ci?.[0])} to ${fmtLift(ex.ci?.[1])}, ${ex.tokensAbove1} of ${s.tokens} tokens agree.`}
            tone="yes"
          />
          <Result
            tag={spansOne(jump.ci) ? 'Not sure' : 'Yes'}
            value={fmtLift(jump.ratio)}
            title="Step right at the line"
            body={`The 1% just above break-even vs the 1% just below. 95% CI ${fmtLift(jump.ci?.[0])} to ${fmtLift(jump.ci?.[1])}.`}
            tone={spansOne(jump.ci) ? 'maybe' : 'yes'}
          />
          {s.wallTest && (
            <Result
              tag={spansOne(s.wallTest.ci) ? 'No' : 'Yes'}
              value={fmtX(s.wallTest.ratio)}
              title="Walls stopping price"
              body={`Rejected at ${(s.wallTest.wall.rate * 100).toFixed(0)}% of walls vs ${(s.wallTest.thin.rate * 100).toFixed(0)}% of quiet levels, ${s.wallTest.tokens} tokens.`}
              tone={spansOne(s.wallTest.ci) ? 'no' : 'yes'}
            />
          )}
        </div>
      </Container>

      {s.supplySold && (
        <Container className="mt-4">
          <Card className="grid items-center gap-6 bg-forest p-6 text-white md:grid-cols-[1fr_auto] md:p-8">
            <div>
              <Eyebrow dark>In tokens, not just wallets</Eyebrow>
              <p className="text-[22px] leading-snug font-semibold tracking-[-0.02em] text-balance md:text-[26px]">
                When price gets back to what they paid, holders sell {fmtPct(s.supplySold.touch * 100)} of their tokens within 4 hours, against{' '}
                {fmtPct(s.supplySold.under * 100)} when it stays just below.
              </p>
              <p className="mt-2 text-sm text-foam/70">
                Average across {s.supplySold.tokens} tokens.
                {s.supplySold.ci && ` The gap is ${fmtX(s.supplySold.ratio)} (95% CI ${fmtX(s.supplySold.ci[0])} to ${fmtX(s.supplySold.ci[1])}, resampling tokens).`}{' '}
                Token pages turn this into the dollars each wall is likely to sell.
              </p>
            </div>
            <p className="font-display text-[56px] leading-none font-semibold tracking-[-0.04em] text-mint tnum md:text-[72px]">{fmtX(s.supplySold.ratio, 1)}</p>
          </Card>
        </Container>
      )}

      <Container className="mt-24">
        <div className="grid gap-10 md:grid-cols-2">
          <div>
            <Eyebrow>Why a fake level</Eyebrow>
            <H2>Being close to even matters. Being exactly even matters more.</H2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              People sell more as a losing position recovers, wherever the line is. A raw comparison would credit all of that to break-even. So we run the same test at levels that
              mean nothing: 20% below each wallet’s cost and 25% above it. The effect at the real level, beyond the fake one, is the part break-even explains.
            </p>
          </div>
          <Card className="self-center">
            <PlaceboBars real={s.ratio} down20={s.placebo.down20} up25={s.placebo.up25} />
          </Card>
        </div>
      </Container>

      <Container className="mt-24">
        <Card className="p-6 md:p-10">
          <div className="mb-8 max-w-[560px]">
            <Eyebrow>Sell rate around break-even</Eyebrow>
            <h3 className="text-2xl font-semibold tracking-[-0.03em]">Selling builds as holders get close, then fades once they’re in profit.</h3>
            <p className="mt-2 text-sm text-muted">Share of wallet-periods with a sell, by distance from each wallet’s own cost. Pooled across all tokens.</p>
          </div>
          <ScheduleChart schedule={s.schedule} />
        </Card>
      </Container>

      <Container className="mt-24">
        <Eyebrow>Token by token</Eyebrow>
        <H2>{s.perToken.filter((t) => t.enough).length} tokens, one pattern.</H2>
        <p className="mt-3 max-w-[560px] text-[15px] text-muted">
          How much more often holders sold in periods that reached their break-even than in periods that stayed up to 25% below it, with a 95% confidence interval. Right of the line means more selling at even.
        </p>
        <ForestPlot rows={s.perToken} />
        {s.excluded.length > 0 && (
          <p className="mt-6 text-sm text-muted">
            Left out: {s.excluded.map((e) => `${e.symbol ?? shortAddr(e.mint)} (${e.reason})`).join('; ')}.
          </p>
        )}
      </Container>

      <section className="mt-28 bg-wash py-20">
        <Container>
          <Eyebrow>Method</Eyebrow>
          <H2 className="mb-12">How the numbers are made</H2>
          <ol className="grid gap-x-16 gap-y-10 md:grid-cols-2">
            {method.map(([t, b], i) => (
              <li key={t} className="flex gap-4">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white font-display text-sm font-semibold text-emerald">{i + 1}</span>
                <div>
                  <p className="font-medium">{t}</p>
                  <p className="mt-1 text-[15px] leading-relaxed text-muted">{b}</p>
                </div>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <Container className="mt-28">
        <section id="proof" className="scroll-mt-28">
          <Eyebrow>Proof</Eyebrow>
          <H2>Every number is pinned on Solana.</H2>
          <p className="mt-3 max-w-[600px] text-[15px] text-muted">
            The weekly report and each token snapshot are hashed with SHA-256 and attested through the Solana Attestation Service on devnet. Change one number and the hash stops matching.
          </p>

          {report && (
            <Card className="mt-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-muted">Weekly report {report.week}</p>
                  <p className="mt-1 font-mono text-xs break-all text-night/70">{report.sha256}</p>
                </div>
                <div className="flex gap-2">
                  {report.attestation && (
                    <a href={explorerAccount(report.attestation)} target="_blank" rel="noreferrer" className={buttonClass('primary', 'h-10 px-5 text-sm')}>
                      Attestation <ArrowUpRight className="size-4" />
                    </a>
                  )}
                  {report.attestTx && (
                    <a href={explorerTx(report.attestTx)} target="_blank" rel="noreferrer" className={buttonClass('soft', 'h-10 px-5 text-sm')}>
                      Transaction
                    </a>
                  )}
                </div>
              </div>
              <ul className="mt-6 space-y-2 border-t border-line pt-6 text-[15px] leading-relaxed text-night/80">
                {report.payload.summary.map((line) => (
                  <li key={line} className="flex gap-3">
                    <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-mint" />
                    {line}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <SnapshotProofs study={s} />
          <Attribution className="mt-6" />
        </section>
      </Container>
    </>
  )
}

function Result({ tag, value, title, body, tone }: { tag: string; value: string; title: string; body: string; tone: 'yes' | 'maybe' | 'no' }) {
  return (
    <div className={cnm('rounded-3xl p-6', tone === 'yes' ? 'bg-night text-white' : 'bg-wash')}>
      <span
        className={cnm(
          'rounded-full px-2.5 py-1 text-xs font-medium',
          tone === 'yes' ? 'bg-mint text-night' : tone === 'maybe' ? 'bg-sun/60 text-night' : 'bg-white text-night',
        )}
      >
        {tag}
      </span>
      <p className={cnm('mt-6 font-display text-[44px] leading-none font-semibold tracking-[-0.045em] tnum', tone === 'yes' ? 'text-mint' : 'text-night')}>{value}</p>
      <p className="mt-3 font-medium">{title}</p>
      <p className={cnm('mt-1 text-sm leading-relaxed', tone === 'yes' ? 'text-foam/70' : 'text-muted')}>{body}</p>
    </div>
  )
}

function ForestPlot({ rows }: { rows: Study['perToken'] }) {
  const list = rows.filter((r) => r.enough && r.ratio && r.ci).sort((a, b) => b.ratio! - a.ratio!)
  const lo = 0.5
  const hi = Math.max(5, ...list.map((r) => r.ci![1]))
  const x = (v: number) => ((Math.log(Math.max(v, lo)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * 100
  return (
    <div className="mt-8 rounded-3xl bg-wash p-4 md:p-6">
      <div className="relative">
        <div className="absolute inset-y-0 w-px bg-night/30" style={{ left: `calc(7rem + (100% - 7rem) * ${Math.round(x(1) * 100) / 10000})` }} />
        {list.map((r) => (
          <Link
            key={r.mint}
            to="/token/$mint"
            params={{ mint: r.mint }}
            className="group relative flex h-7 items-center rounded-lg hover:bg-white"
          >
            <span className="w-28 shrink-0 truncate pl-2 text-sm text-muted group-hover:text-night">{r.symbol ?? shortAddr(r.mint)}</span>
            <span className="relative h-full flex-1">
              <span
                className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-emerald/35"
                style={{ left: cssPct(x(r.ci![0])), width: cssPct(x(r.ci![1]) - x(r.ci![0])) }}
              />
              <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald ring-2 ring-wash" style={{ left: cssPct(x(r.ratio!)) }} />
            </span>
          </Link>
        ))}
      </div>
      <div className="mt-3 flex pl-28 text-xs text-faint tnum">
        <span className="relative flex-1">
          {[0.5, 1, 2, 4].map((t) => (
            <span key={t} className="absolute -translate-x-1/2" style={{ left: cssPct(x(t)) }}>{t}x</span>
          ))}
        </span>
      </div>
    </div>
  )
}

function SnapshotProofs({ study }: { study: Study }) {
  const symbol = new Map(study.perToken.map((t) => [t.mint, t.symbol]))
  return (
    <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {study.snapshots.map((s) => (
        <div key={s.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3 text-sm">
          <Link to="/token/$mint" params={{ mint: s.mint }} className="font-medium hover:text-emerald">
            {symbol.get(s.mint) ?? shortAddr(s.mint)}
          </Link>
          {s.attestation ? (
            <a href={explorerAccount(s.attestation)} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-mono text-xs text-emerald hover:underline">
              {shortAddr(s.attestation)} <ArrowUpRight className="size-3" />
            </a>
          ) : (
            <span className="text-xs text-faint">pending</span>
          )}
        </div>
      ))}
    </div>
  )
}

const method = [
  ['Every trade, every pool', 'Full trade history from CoinGecko’s on-chain trades endpoint, across all of a token’s pools, netted per transaction so routed swaps don’t double count.'],
  ['A cost basis per wallet', 'Average cost from each wallet’s own buys and sells. Tokens received by transfer inherit the sender’s cost, or the market price at the time.'],
  ['Checked against CoinGecko', 'Our net position for the top traders is compared with CoinGecko’s own numbers. A token needs 80% within 2% to join the study.'],
  ['4-hour periods', 'For each wallet and each 4-hour period, we note whether price reached its break-even and whether it sold.'],
  ['A fair comparison', 'Mantel-Haenszel ratios within each period, so busy days don’t swamp quiet ones. Fake levels at -20% and +25% catch the general “close to even” effect.'],
  ['Honest error bars', 'Confidence intervals come from resampling whole tokens, since wallets in the same token aren’t independent.'],
  ['A backtest for walls', 'Replayed day by day with no look-ahead: when price first reaches a wall, does it get turned back within 24 hours more often than at a quiet level?'],
  ['Hashed and attested', 'Each snapshot’s canonical JSON is hashed, and the hash is written to Solana through the Solana Attestation Service.'],
] as const
