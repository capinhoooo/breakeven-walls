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

function TokenPage() {
  const { mint } = Route.useParams()
  const { data: snap } = useQuery(wallsQuery(mint))
  const { data: info } = useQuery(tokenQuery(mint))
  const candles = useQuery(ohlcvQuery(mint))
  const live = useQuery({
    queryKey: ['live'],
    queryFn: api.live,
    staleTime: 60_000,
    retry: false,
  })
  if (!snap) return null

  const t = info?.token
  const d = snap.distribution
  // Already re-measured from the live price, nearest first (anchorLive).
  const upWalls = d.walls
  const s = snap.strength
  const full = snap.mode === 'full'
  const sp = full ? (snap.sellPressure ?? null) : null
  const onTape = live.data?.mints.includes(mint)
  // Under 5% of float with a known cost: shares computed from it would read as findings.
  const noData = d.coverage < 0.05

  return (
    <Container wide className="pt-28 md:pt-32">
      <Link
        to="/"
        hash="tokens"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted hover:text-night"
      >
        <ArrowLeft className="size-4" /> All tokens
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <TokenAvatar
            src={t?.imageUrl ?? null}
            symbol={t?.symbol ?? null}
            size={56}
          />
          <div>
            <h1 className="text-[34px] leading-none font-semibold tracking-[-0.04em] md:text-[44px]">
              {t?.symbol ?? shortAddr(mint)}
            </h1>
            <p className="mt-1.5 text-sm text-muted">
              {t?.name} · <span className="tnum">{fmtPrice(d.price)}</span> ·{' '}
              {t?.launchpad ?? 'Solana'}
            </p>
            <p className="mt-1 text-xs text-faint">
              {snap.live
                ? `Price live from CoinGecko. Holders and walls as of ${fmtDate(snap.generatedAt)}.`
                : `Price and walls as of ${fmtDate(snap.generatedAt)}.`}
            </p>
            {info?.activity?.h24?.traders != null && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-wash px-2.5 py-1 text-xs text-forest tnum">
                <span className="size-1.5 rounded-full bg-mint" />
                {info.activity.h24.traders} wallets traded in 24h
                {info.activity.h1?.traders != null && `, ${info.activity.h1.traders} in the last hour`}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {full && (
            <>
              <a
                href={blinkUrl(mint)}
                target="_blank"
                rel="noreferrer"
                className={buttonClass('primary', 'h-10 px-5 text-sm')}
              >
                <Sparkles className="size-4" /> My break-even
              </a>
              <a
                href={ogCardUrl(mint)}
                target="_blank"
                rel="noreferrer"
                className={buttonClass('soft', 'h-10 px-5 text-sm')}
              >
                Share card
              </a>
              <EmbedButton mint={mint} />
            </>
          )}
        </div>
      </div>

      {snap.historyComplete === false && (
        <p className="mt-6 rounded-2xl bg-sun/25 px-4 py-3 text-sm text-night">
          This token’s trade history is still loading, so these walls may be out
          of date.
        </p>
      )}

      {!full && (
        <p className="mt-6 rounded-2xl bg-foam/60 px-4 py-3 text-sm text-forest">
          {snap.supplyEstimate === null
            ? 'This token is too new for CoinGecko’s holder index, so there’s no quick view yet. Rebuild it from every trade below: young tokens take seconds.'
            : <>
                Quick view: built from CoinGecko’s cost data for this token’s largest holders, not from every trade.
                {d.coverage < 0.05 && ' Most of those holders have no cost data (often exchanges or pools), so there isn’t enough here to draw walls.'}
              </>}
        </p>
      )}

      {full && !noData && <Verdict symbol={t?.symbol ?? null} wall={upWalls[0] ?? null} sp={sp} />}

      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label="Underwater supply"
          value={noData ? 'No data' : fmtPct((d.underwater / d.float) * 100)}
          hint={
            noData
              ? 'Too few holders with a known cost'
              : snap.live ? 'of float underwater when the walls were measured' : 'of float bought above today’s price'
          }
        />
        <Metric
          label="Nearest wall"
          value={
            noData
              ? 'No data'
              : upWalls[0]
                ? upWalls[0].distancePct < 0.5
                  ? 'At price'
                  : `+${fmtPct(upWalls[0].distancePct)}`
                : 'None'
          }
          hint={
            noData
              ? 'Needs holders with a known cost'
              : upWalls[0]
                ? `${fmtPct(upWalls[0].pctFloat)} of float, ${upWalls[0].wallets} wallets`
                : 'No big cluster above price'
          }
        />
        {sp ? (
          // Supply-weighted: tokens sold within 4h of reaching break-even, against holders just below.
          <Metric
            label="Sold within 4h at even"
            value={fmtPct(sp.share * 100)}
            hint={sp.baseline !== null ? `of their tokens, vs ${fmtPct(sp.baseline * 100)} just below` : 'of their tokens'}
          />
        ) : (
          <Metric
            label="Sells at break-even"
            value={!s ? 'Needs rebuild' : s.enough ? fmtX(s.ratio) : 'Too few'}
            hint={
              !s
                ? 'Measured on full reconstructions'
                : s.enough && s.ci
                  ? `95% CI ${fmtX(s.ci[0])} to ${fmtX(s.ci[1])}`
                  : (s.reason ?? 'Not enough touches yet')
            }
          />
        )}
        <Metric
          label="Float covered"
          value={fmtPct(d.coverage * 100)}
          hint={
            snap.tradeRange
              ? `${fmtCompact(snap.tradeRange.count)} trades since ${fmtDate(snap.tradeRange.first)}`
              : 'Top holders with known cost'
          }
        />
      </div>

      <Card className="mt-4 bg-white p-3 ring-1 ring-line md:p-5">
        {candles.data ? (
          <SwipeFrame>
            <WallChart
              candles={candles.data.candles}
              buckets={d.buckets}
              walls={d.walls}
              price={d.price}
              float={d.float}
            />
          </SwipeFrame>
        ) : (
          <div className="grid h-[360px] place-items-center text-sm text-muted">
            {candles.isError
              ? 'Price history is unavailable right now. The walls below are still current.'
              : 'Loading price history…'}
          </div>
        )}
      </Card>
      <Attribution className="mt-3 px-1" />

      {!full && <RebuildPanel mint={mint} />}
      {onTape && <LiveTape mint={mint} />}

      <div
        className={cnm(
          'mt-4 grid gap-4 [&>*]:min-w-0',
          !noData && 'lg:grid-cols-[1.2fr_1fr]',
        )}
      >
        {!noData && (
          <Card>
            <h2 className="text-lg font-semibold tracking-[-0.02em]">
              Supply that breaks even on the way up
            </h2>
            <p className="mt-1 text-sm text-muted">
              Share of float whose cost sits between today’s price and each
              level.
            </p>
            <div className="mt-6 space-y-4">
              {[1.1, 1.25, 1.5, 2].map((m) => {
                const pct = clearedBy(snap, m)
                return (
                  <div key={m} className="flex items-center gap-4">
                    <span className="w-12 text-sm font-medium tnum">
                      +{Math.round((m - 1) * 100)}%
                    </span>
                    <div className="h-2.5 flex-1 rounded-full bg-white">
                      <div
                        className="h-full rounded-full bg-mint"
                        style={{ width: cssPct(Math.min(100, pct * 1.5)) }}
                      />
                    </div>
                    <span className="w-14 text-right text-sm tnum">
                      {fmtPct(pct)}
                    </span>
                  </div>
                )
              })}
            </div>
          </Card>
        )}

        <WalletCheck mint={mint} symbol={t?.symbol ?? null} price={d.price} sample={info?.sampleHolder ?? null} />
      </div>

      {upWalls.length > 0 && (
        <Card className="mt-4">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">
            Walls above price
          </h2>
          {sp && (
            <p className="mt-1 text-sm text-muted">
              In this token’s history, holders sold {fmtPct(sp.share * 100)} of their tokens within {sp.periodHours} hours of price reaching what they paid
              {sp.baseline !== null && <> (vs {fmtPct(sp.baseline * 100)} when it stayed just below)</>}. Applied to each wall, that’s the selling to expect on
              arrival. An estimate from history, not a forecast.
            </p>
          )}
          <div className="mt-4 divide-y divide-line">
            {upWalls.map((w) => {
              const p = sp?.walls.find((x) => x.lo === w.lo)
              return (
              <div
                key={w.lo}
                className={cnm('grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-3 text-sm sm:gap-2', p ? 'sm:grid-cols-5' : 'sm:grid-cols-4')}
              >
                <span className="text-[13px] font-medium whitespace-nowrap tnum sm:text-sm">
                  {fmtPrice(w.lo)} to {fmtPrice(w.hi)}
                </span>
                <span className="text-right text-muted tnum sm:text-left">
                  {w.distancePct < 0.5
                    ? 'at price'
                    : `+${fmtPct(w.distancePct)} away`}
                </span>
                <span className="tnum">{fmtPct(w.pctFloat)} of float</span>
                <span className="hidden text-muted tnum sm:block">
                  {w.wallets} wallets, held ~{Math.round(w.medianAgeDays)}d
                </span>
                {p && (
                  <span className="text-right tnum sm:text-left" title={p.usdCi ? `95% range ${fmtUsd(p.usdCi[0])} to ${fmtUsd(p.usdCi[1])}` : undefined}>
                    <span className="font-medium">~{fmtUsd(p.usd)}</span>
                    <span className="text-muted"> likely sold</span>
                  </span>
                )}
              </div>
              )
            })}
          </div>
        </Card>
      )}

      {full && snap.wallTest?.caseFiles && <CaseFiles cases={snap.wallTest.caseFiles} symbol={t?.symbol ?? null} baseline={sp?.baseline ?? null} />}
      <HoldersCard mint={mint} />
      {full && <Proof snap={snap} />}
      <SourcesPanel snap={snap} activity={info?.activity ?? null} />
    </Container>
  )
}

// supplyToClear is cumulative from the snapshot price, so subtract what live price has already passed.
function clearedBy(snap: WallsSnapshot, mult: number): number {
  const d = snap.distribution
  const upTo = (target: number) => {
    let pct = 0
    for (const p of d.supplyToClear) {
      if (p.price > target) break
      pct = p.pctFloat
    }
    return pct
  }
  return Math.max(0, upTo(d.price * mult) - upTo(d.price))
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string
  value: string
  hint: string
}) {
  return (
    <div className="min-w-0 rounded-3xl bg-wash p-4 md:p-5">
      <p className="text-[13px] text-muted md:text-sm">{label}</p>
      <p className="mt-2 font-display text-[24px] leading-none font-semibold tracking-[-0.04em] break-words tnum md:text-[30px]">
        {value}
      </p>
      <p className="mt-2 text-xs text-faint">{hint}</p>
    </div>
  )
}

function WalletCheck({
  mint,
  symbol,
  price,
  sample,
}: {
  mint: string
  symbol: string | null
  price: number
  sample: string | null
}) {
  const [address, setAddress] = useState('')
  const check = useMutation({
    mutationFn: (a: string) => api.walletBasis(a, mint),
  })
  const valid = BASE58.test(address.trim())
  const r = check.data
  const gap = r?.basis ? (r.basis / price - 1) * 100 : null

  return (
    <Card className="bg-forest text-white">
      <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
        <Wallet className="size-5 text-mint" /> Where’s your break-even?
      </h2>
      <p className="mt-1 text-sm text-foam/70">
        Paste a wallet to see what it paid for {symbol ?? 'this token'} and how
        far it is from even.
      </p>
      <form
        className="mt-5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) check.mutate(address.trim())
        }}
      >
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Wallet address"
          spellCheck={false}
          className="h-11 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-sm text-white outline-none placeholder:text-foam/40 focus:ring-2 focus:ring-mint"
          aria-label="Wallet address"
        />
        <button
          type="submit"
          disabled={!valid || check.isPending}
          className={buttonClass(
            'mint',
            'h-11 px-5 text-sm disabled:opacity-50',
          )}
        >
          {check.isPending ? 'Checking…' : 'Check'}
        </button>
      </form>
      {sample && (
        <button
          type="button"
          onClick={() => (setAddress(sample), check.mutate(sample))}
          className="mt-2 px-1 text-xs text-mint hover:underline"
        >
          No wallet handy? Try a real holder ({shortAddr(sample)})
        </button>
      )}
      {check.isError && (
        <p className="mt-3 text-sm text-sun">{check.error.message}</p>
      )}
      {r && (
        <div className="mt-5 rounded-2xl bg-white/8 p-4 text-sm">
          {r.basis ? (
            <>
              <p className="text-foam/70">Average cost</p>
              <p className="font-display text-2xl font-semibold tnum">
                {fmtPrice(r.basis)}
              </p>
              <p className="mt-2 text-foam/80">
                {gap! > 0
                  ? `Price needs to rise ${fmtPct(gap)} to get back to even.`
                  : `Already ${fmtPct(-gap!)} in profit.`}
                {r.deeperPct != null &&
                  ` ${fmtPct(r.deeperPct, 0)} of tracked supply was bought at a higher price.`}
              </p>
            </>
          ) : (
            <p className="text-foam/80">
              This wallet has no position we can price for this token.
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

function Proof({ snap }: { snap: WallsSnapshot }) {
  const verify = useQuery({ ...verifyQuery(snap.id), enabled: false })
  const [copied, setCopied] = useState(false)
  const v = snap.validation
  const share = v ? (v.netWithin2pct ?? v.within2pct) / v.compared : null

  return (
    <section className="mt-4 grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
      <Card>
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
          <ShieldCheck className="size-5 text-emerald" /> Proof on Solana
        </h2>
        <p className="mt-1 text-sm text-muted">
          This snapshot’s SHA-256 is attested on Solana devnet. Recompute it to
          check nothing changed.
        </p>
        <button
          type="button"
          onClick={() =>
            navigator.clipboard
              .writeText(snap.sha256)
              .then(() => setCopied(true))
          }
          className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 text-left font-mono text-xs text-night/80"
        >
          <span className="truncate">{snap.sha256}</span>
          {copied ? (
            <Check className="size-4 shrink-0 text-emerald" />
          ) : (
            <Copy className="size-4 shrink-0 text-faint" />
          )}
        </button>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => verify.refetch()}
            className={buttonClass('primary', 'h-10 px-5 text-sm')}
          >
            {verify.isFetching ? 'Checking…' : 'Verify now'}
          </button>
          {snap.attestation && (
            <a
              href={explorerAccount(snap.attestation)}
              target="_blank"
              rel="noreferrer"
              className={buttonClass('soft', 'h-10 px-5 text-sm')}
            >
              Attestation <ArrowUpRight className="size-4" />
            </a>
          )}
        </div>
        {verify.data && (
          <ul className="mt-4 space-y-1.5 text-sm">
            <CheckRow
              ok={verify.data.payloadMatches}
              text="Stored data matches its hash"
            />
            <CheckRow
              ok={verify.data.onchainMatches === true}
              text={
                verify.data.onchainMatches == null
                  ? 'Not attested yet'
                  : 'Hash matches the on-chain attestation'
              }
            />
          </ul>
        )}
        {verify.isError && (
          <p className="mt-3 text-sm text-coral">{verify.error.message}</p>
        )}
      </Card>

      <Card>
        <h2 className="text-lg font-semibold tracking-[-0.02em]">
          Data quality
        </h2>
        <dl className="mt-4 space-y-3 text-sm">
          <Row
            k="Matches CoinGecko top traders"
            v={
              v && share != null
                ? `${Math.round(share * v.compared)} of ${v.compared} within 2%`
                : '–'
            }
            good={share != null && share >= 0.8}
          />
          <Row
            k="Daily volume vs pool candles"
            v={
              snap.completeness?.medianRatio != null
                ? `${(snap.completeness.medianRatio * 100).toFixed(0)}% median`
                : '–'
            }
            good={
              snap.completeness?.medianRatio != null &&
              snap.completeness.medianRatio >= 0.9
            }
          />
          <Row
            k="Holders reconciled"
            v={
              snap.reconciliation
                ? `${snap.reconciliation.holders} wallets`
                : '–'
            }
            good={snap.reconciliation?.balancesSumToSupply}
          />
          <Row k="Snapshot taken" v={fmtDate(snap.generatedAt)} />
        </dl>
      </Card>
    </section>
  )
}

function CheckRow({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li
      className={cnm(
        'flex items-center gap-2',
        ok ? 'text-emerald' : 'text-coral',
      )}
    >
      <Check className={cnm('size-4', !ok && 'opacity-30')} /> {text}
    </li>
  )
}

function Row({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{k}</dt>
      <dd className="flex items-center gap-1.5 text-right font-medium tnum">
        {good && <span className="size-1.5 rounded-full bg-mint" />}
        {v}
      </dd>
    </div>
  )
}

function NoSnapshot({ data }: { data?: unknown }) {
  const { readOnly, mint } = (data ?? {}) as { readOnly?: boolean; mint?: string }
  if (readOnly && mint) return <NotRebuilt mint={mint} />
  return (
    <Container className="pt-40 pb-20 text-center">
      <img src="/art/magnifier.svg" alt="" className="mx-auto h-24" />
      <h1 className="mt-6 text-4xl font-semibold tracking-[-0.04em]">
        {readOnly ? 'Not in the recorded data' : 'We couldn’t find that token'}
      </h1>
      <p className="mx-auto mt-3 max-w-md text-muted">
        {readOnly
          ? 'This copy runs on recorded data without a CoinGecko key, so only the tokens in the list are available. Add a key to the backend to open any Solana token.'
          : 'CoinGecko has no Solana token at this address, or it has no pools yet. Check the address, or pick one from the list.'}
      </p>
      <Link to="/" hash="tokens" className={buttonClass('primary', 'mt-8')}>
        Browse tokens
      </Link>
    </Container>
  )
}

// One plain-English answer to "what happens if price goes up from here?", from numbers shown below.
function Verdict({
  symbol,
  wall,
  sp,
}: {
  symbol: string | null
  wall: WallsSnapshot['distribution']['walls'][number] | null
  sp: WallsSnapshot['sellPressure'] | null
}) {
  const name = symbol ? `$${symbol}` : 'This token'
  const usd = wall && sp ? sp.walls.find((w) => w.lo === wall.lo)?.usd : undefined
  let text: string
  if (!wall) {
    text = `${name} has no wall above its price: the holders still underwater are spread thin, so no single level is crowded with people waiting to break even.`
  } else {
    const where = wall.distancePct < 0.5 ? 'right at the current price' : `${fmtPct(wall.distancePct)} above the current price`
    text = `${fmtPct(wall.pctFloat)} of ${name}’s float breaks even ${where}.`
    if (sp && usd !== undefined)
      text += ` On this token, holders sold ${fmtPct(sp.share * 100)} of their tokens within 4 hours of getting their money back, so expect about ${fmtUsd(usd)} of selling if price gets there. Walls don’t stop price on their own, but they tell you how much supply is waiting.`
  }
  return (
    <p className="mt-6 max-w-[760px] text-[16px] leading-snug font-medium tracking-[-0.01em] text-pretty text-night md:text-[19px]">
      {text}
    </p>
  )
}
