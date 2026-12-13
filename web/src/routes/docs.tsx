import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, Loader2, X } from 'lucide-react'
import { Container, buttonClass } from '@/components/elements/ui'
import EndpointCard, { MethodBadge } from '@/components/docs/EndpointCard'
import { CodeTabs, CopyButton } from '@/components/docs/Code'
import { SAMPLE, errorCodes, groups } from '@/data/apiDocs'
import { API_URL, api, explorerAccount } from '@/lib/api'
import { canonicalJson, sha256Hex } from '@/lib/canonical'
import { cnm } from '@/utils/style'

export const Route = createFileRoute('/docs')({
  head: () => ({
    meta: [
      { title: 'API docs · Break-Even Walls' },
      { name: 'description', content: 'Free JSON API for Solana break-even walls, the holder study, and on-chain proofs. No key needed.' },
    ],
  }),
  component: DocsPage,
})

const guides = [
  { id: 'overview', title: 'Overview' },
  { id: 'responses', title: 'Responses' },
  { id: 'errors', title: 'Errors' },
  { id: 'limits', title: 'Rate limits' },
  { id: 'verify', title: 'Verify it yourself' },
]

function useScrollSpy(ids: string[]) {
  const [active, setActive] = useState(ids[0])
  useEffect(() => {
    const onScroll = () => {
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.45) current = id
      }
      setActive(current)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [ids])
  return active
}

const allIds = [...guides.map((g) => g.id), ...groups.flatMap((g) => g.endpoints.map((e) => e.id))]

function DocsPage() {
  const active = useScrollSpy(allIds)

  return (
    <Container wide className="pt-28 md:pt-32">
      <div className="grid gap-10 lg:grid-cols-[220px_1fr]">
        <aside className="hidden lg:block">
          <nav className="sticky top-24 max-h-[calc(100vh-7rem)] space-y-6 overflow-y-auto pr-2 pb-10 text-sm" aria-label="Docs">
            <NavGroup title="Getting started">
              {guides.map((g) => (
                <NavLink key={g.id} id={g.id} active={active === g.id}>{g.title}</NavLink>
              ))}
            </NavGroup>
            {groups.map((g) => (
              <NavGroup key={g.id} title={g.title}>
                {g.endpoints.map((e) => (
                  <NavLink key={e.id} id={e.id} active={active === e.id}>
                    <span className={cnm('w-8 font-mono text-[10px] font-semibold', e.method === 'GET' ? 'text-emerald' : 'text-[#b8862b]')}>{e.method}</span>
                    {e.title}
                  </NavLink>
                ))}
              </NavGroup>
            ))}
          </nav>
        </aside>

        <div className="min-w-0">
          <header className="border-b border-line pb-10">
            <p className="mb-3 text-[13px] font-medium text-emerald">API reference</p>
            <h1 className="text-[40px] leading-[1.05] font-semibold tracking-[-0.045em] md:text-[56px]">Build on break-even walls.</h1>
            <p className="mt-4 max-w-[600px] text-[17px] leading-relaxed text-muted">
              The same data behind this site, as plain JSON: walls for every token we track, the holder study, live trades, and the hashes that prove nothing changed. Free, no key.
            </p>
          </header>

          <Guide id="overview" title="Overview">
            <p>Every endpoint is a simple HTTP call. Point requests at the base URL:</p>
            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-night px-4 py-3">
              <code className="truncate font-mono text-[13px] text-mint">{API_URL}</code>
              <CopyButton text={API_URL} />
            </div>
            <p className="mt-6">Try the first call: the leaderboard of tokens and their nearest walls.</p>
            <div className="mt-4">
              <CodeTabs
                tabs={[
                  { label: 'cURL', code: `curl '${API_URL}/token'` },
                  {
                    label: 'JavaScript',
                    code: `const res = await fetch('${API_URL}/token')\nconst { data } = await res.json()\n\nfor (const t of data) {\n  console.log(t.symbol, t.nearestWall?.distancePct, t.nearestWall?.pctFloat)\n}`,
                  },
                  {
                    label: 'Python',
                    code: `import requests\n\ndata = requests.get("${API_URL}/token").json()["data"]\nfor t in data:\n    wall = t["nearestWall"] or {}\n    print(t["symbol"], wall.get("distancePct"), wall.get("pctFloat"))`,
                  },
                ]}
              />
            </div>
            <ul className="mt-6 space-y-2">
              <Li>Prices are in USD. Percentages are 0 to 100. Times are ISO 8601 in UTC.</Li>
              <Li>A wall is a band of break-even prices holding at least 0.5% of the float, with lo and hi in USD.</Li>
              <Li>On-chain data comes from CoinGecko’s on-chain API (GeckoTerminal). Please credit it when you show it.</Li>
            </ul>
          </Guide>

          <Guide id="responses" title="Responses">
            <p>JSON endpoints wrap their result in the same envelope, so you can check one field before reading data.</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <CodeTabs tabs={[{ label: 'Success', code: `{\n  "success": true,\n  "error": null,\n  "data": { ... }\n}` }]} />
              <CodeTabs
                tabs={[
                  {
                    label: 'Error',
                    code: `{\n  "success": false,\n  "error": {\n    "code": "INVALID_MINT",\n    "message": "Invalid Solana mint address"\n  },\n  "data": null,\n  "timestamp": "2026-12-09T13:41:48.551Z"\n}`,
                  },
                ]}
              />
            </div>
            <p className="mt-4">
              The two exceptions follow their own standards: Solana Actions return the Actions spec shapes, and share cards return PNG images.
            </p>
          </Guide>

          <Guide id="errors" title="Errors">
            <p>The HTTP status tells you the kind of problem; error.code tells you exactly which one. Messages never include internals.</p>
            <div className="mt-4 overflow-hidden rounded-2xl border border-line">
              {errorCodes.map(([code, status, desc]) => (
                <div key={code} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-b border-line px-4 py-3 text-sm last:border-b-0 sm:grid-cols-[190px_56px_1fr]">
                  <code className="font-mono text-[12.5px] font-medium text-night">{code}</code>
                  <span className={cnm('font-mono text-[12.5px] tnum sm:order-none', status >= 500 ? 'text-coral' : status >= 429 ? 'text-[#b8862b]' : 'text-emerald')}>
                    {status}
                  </span>
                  <span className="col-span-2 text-muted sm:col-span-1">{desc}</span>
                </div>
              ))}
            </div>
          </Guide>

          <Guide id="limits" title="Rate limits">
            <p>
              Each IP gets 120 requests a minute across the API. Heavier endpoints have their own, lower limit, shown next to the endpoint below. Going over returns
              <code className="mx-1 rounded bg-wash px-1.5 py-0.5 font-mono text-[13px]">429</code>
              with a retry-after header; wait that many seconds and try again.
            </p>
            <p className="mt-3">Snapshots refresh once a day, so polling walls more often than every few minutes only spends your limit.</p>
          </Guide>

          <Guide id="verify" title="Verify it yourself">
            <p>
              Every snapshot is hashed and the hash is written to Solana. To check one, sort its keys, round numbers to 12 significant digits, hash the result with SHA-256, and
              compare. The panel below does exactly that in your browser, without trusting our verify endpoint.
            </p>
            <VerifyPanel />
            <div className="mt-4">
              <CodeTabs
                tabs={[
                  {
                    label: 'JavaScript',
                    code: `const canonical = (v) =>\n  typeof v === 'number' ? JSON.stringify(Number(v.toPrecision(12)))\n  : v === null || typeof v !== 'object' ? JSON.stringify(v ?? null)\n  : Array.isArray(v) ? \`[\${v.map(canonical).join(',')}]\`\n  : \`{\${Object.keys(v).filter((k) => v[k] !== undefined).sort()\n      .map((k) => \`\${JSON.stringify(k)}:\${canonical(v[k])}\`).join(',')}}\`\n\nconst { data } = await (await fetch('${API_URL}/snapshot/<id>')).json()\nconst bytes = new TextEncoder().encode(canonical(data.payload))\nconst hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]\n  .map((b) => b.toString(16).padStart(2, '0')).join('')\n\nconsole.log(hash === data.sha256) // then compare with the attestation on Solana`,
                  },
                ]}
              />
            </div>
          </Guide>

          {groups.map((g) => (
            <section key={g.id} className="mt-16">
              <div className="mb-2 rounded-3xl bg-wash px-6 py-5">
                <h2 className="text-[26px] font-semibold tracking-[-0.035em]">{g.title}</h2>
                <p className="mt-1 text-[15px] text-muted">{g.intro}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {g.endpoints.map((e) => (
                    <a key={e.id} href={`#${e.id}`} className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs hover:ring-1 hover:ring-mint">
                      <MethodBadge method={e.method} />
                      <span className="font-mono text-night/70">{e.path}</span>
                    </a>
                  ))}
                </div>
              </div>
              {g.endpoints.map((e) => (
                <EndpointCard key={e.id} e={e} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </Container>
  )
}

function NavGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 px-2 text-xs font-medium text-faint">{title}</p>
      <ul className="space-y-0.5">{children}</ul>
    </div>
  )
}

function NavLink({ id, active, children }: { id: string; active: boolean; children: React.ReactNode }) {
  return (
    <li>
      <a
        href={`#${id}`}
        className={cnm('flex items-center rounded-lg px-2 py-1.5 transition-colors', active ? 'bg-foam/60 font-medium text-night' : 'text-muted hover:bg-wash hover:text-night')}
      >
        {children}
      </a>
    </li>
  )
}

function Guide({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28 border-b border-line py-12 text-[15px] leading-relaxed text-night/80">
      <h2 className="mb-4 text-[26px] font-semibold tracking-[-0.035em] text-night">{title}</h2>
      {children}
    </section>
  )
}

function Li({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-mint" />
      <span>{children}</span>
    </li>
  )
}

type Step = { label: string; state: 'idle' | 'busy' | 'ok' | 'fail'; detail?: string }

function VerifyPanel() {
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [attestation, setAttestation] = useState<string | null>(null)

  const run = async () => {
    const s: Step[] = [
      { label: 'Fetch the latest snapshot', state: 'busy' },
      { label: 'Canonicalize the payload', state: 'idle' },
      { label: 'SHA-256 in your browser', state: 'idle' },
      { label: 'Compare with the hash on Solana', state: 'idle' },
    ]
    const set = (i: number, patch: Partial<Step>) => {
      s[i] = { ...s[i]!, ...patch }
      setSteps([...s])
    }
    setSteps([...s])
    try {
      const walls = await api.walls(SAMPLE.mint)
      const snap = await fetch(`${API_URL}/snapshot/${walls.id}`).then((r) => r.json())
      const payload = snap.data.payload
      set(0, { state: 'ok', detail: `${walls.id}, ${Object.keys(payload).length} top-level fields` })
      set(1, { state: 'busy' })
      const text = canonicalJson(payload)
      set(1, { state: 'ok', detail: `${new TextEncoder().encode(text).length.toLocaleString()} bytes` })
      set(2, { state: 'busy' })
      const hash = await sha256Hex(text)
      set(2, { state: hash === snap.data.sha256 ? 'ok' : 'fail', detail: hash })
      set(3, { state: 'busy' })
      const v = await api.verify(walls.id)
      setAttestation(v.attestation)
      set(3, {
        state: v.onchainMatches ? 'ok' : 'fail',
        detail: v.onchainMatches ? `Attestation on ${v.cluster} holds the same hash` : 'No matching attestation found',
      })
    } catch (err) {
      const i = s.findIndex((x) => x.state === 'busy')
      set(i < 0 ? 0 : i, { state: 'fail', detail: err instanceof Error ? err.message : 'Failed' })
    }
  }

  return (
    <div className="mt-5 rounded-3xl bg-forest p-5 text-white md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-medium">Check the MUTTS snapshot now</p>
        <div className="flex gap-2">
          <button type="button" onClick={run} className={buttonClass('mint', 'h-10 px-5 text-sm')}>
            {steps ? 'Run again' : 'Verify'}
          </button>
          {attestation && (
            <a href={explorerAccount(attestation)} target="_blank" rel="noreferrer" className={buttonClass('ghost', 'h-10 px-4 text-sm')}>
              Explorer <ArrowUpRight className="size-4" />
            </a>
          )}
        </div>
      </div>
      {steps && (
        <ol className="mt-5 space-y-3">
          {steps.map((st, i) => (
            <li key={st.label} className="flex gap-3">
              <span
                className={cnm(
                  'grid size-6 shrink-0 place-items-center rounded-full text-xs',
                  st.state === 'ok' ? 'bg-mint text-night' : st.state === 'fail' ? 'bg-coral text-white' : 'bg-white/10 text-foam/60',
                )}
              >
                {st.state === 'ok' ? <Check className="size-3.5" /> : st.state === 'fail' ? <X className="size-3.5" /> : st.state === 'busy' ? <Loader2 className="size-3.5 animate-spin" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-sm">{st.label}</p>
                {st.detail && <p className="truncate font-mono text-xs text-foam/60">{st.detail}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
