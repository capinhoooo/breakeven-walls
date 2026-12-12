import { useState } from 'react'
import { Play, Timer } from 'lucide-react'
import type { Endpoint } from '@/data/apiDocs'
import { API_URL } from '@/lib/api'
import { cnm } from '@/utils/style'
import { CodeTabs, JsonView } from './Code'

export function MethodBadge({ method }: { method: string }) {
  return (
    <span
      className={cnm(
        'inline-flex h-6 items-center rounded-md px-2 font-mono text-[11px] font-semibold tracking-wide',
        method === 'GET' ? 'bg-foam text-forest' : 'bg-sun/50 text-night',
      )}
    >
      {method}
    </span>
  )
}

/** Path with :params picked out. */
export function PathText({ path }: { path: string }) {
  return (
    <span className="font-mono text-[14px] break-all">
      {path.split(/(:[a-zA-Z]+)/).map((part, i) =>
        part.startsWith(':') ? (
          <span key={i} className="rounded bg-mint/20 px-0.5 text-emerald">{part}</span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </span>
  )
}

function samples(e: Endpoint) {
  const url = `${API_URL}${e.tryPath ?? e.path}`
  if (e.method === 'POST') {
    const body = e.params?.some((p) => p.in === 'body') ? `\n  -H 'Content-Type: application/json' \\\n  -d '{"account":"<wallet>"}'` : ''
    return [{ label: 'cURL', code: `curl -X POST '${url}'${body ? ` \\${body}` : ''}` }]
  }
  if (e.raw === 'stream') return [{ label: 'cURL', code: `curl -N '${url}'` }, { label: 'Browser', code: `const es = new EventSource('${url}')\nes.addEventListener('trade', (e) => console.log(JSON.parse(e.data)))` }]
  if (e.raw === 'image') return [{ label: 'HTML', code: `<img src="${url}" alt="Break-even walls" />` }, { label: 'cURL', code: `curl -o card.png '${url}'` }]
  return [
    { label: 'cURL', code: `curl '${url}'` },
    { label: 'JavaScript', code: `const res = await fetch('${url}')\nconst { success, data, error } = await res.json()` },
  ]
}

type Result = { status: number; ms: number; body: unknown } | { image: string; ms: number } | { error: string }

export default function EndpointCard({ e }: { e: Endpoint }) {
  const [result, setResult] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async () => {
    if (!e.tryPath) return
    setBusy(true)
    const t0 = performance.now()
    try {
      if (e.raw === 'image') {
        const res = await fetch(`${API_URL}${e.tryPath}`)
        const blob = await res.blob()
        setResult({ image: URL.createObjectURL(blob), ms: Math.round(performance.now() - t0) })
      } else {
        const res = await fetch(`${API_URL}${e.tryPath}`)
        const body = await res.json().catch(() => null)
        setResult({ status: res.status, ms: Math.round(performance.now() - t0), body })
      }
    } catch (err) {
      setResult({ error: err instanceof Error ? err.message : 'Request failed' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <article id={e.id} className="scroll-mt-28 border-t border-line py-12 first:border-t-0 first:pt-2">
      <div className="flex flex-wrap items-center gap-3">
        <MethodBadge method={e.method} />
        <PathText path={e.path} />
        {e.limit && <span className="rounded-full bg-wash px-2.5 py-0.5 text-xs text-muted">{e.limit}</span>}
      </div>
      <h3 className="mt-4 text-[22px] font-semibold tracking-[-0.03em]">{e.title}</h3>
      <p className="mt-2 max-w-[640px] text-[15px] leading-relaxed text-muted">{e.desc}</p>

      <div className="mt-6 grid gap-5 [&>*]:min-w-0">
        <div className="grid gap-5 md:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
          {e.params && (
            <div>
              <p className="mb-2 text-[13px] font-medium text-night">Parameters</p>
              <div className="divide-y divide-line rounded-2xl border border-line">
                {e.params.map((p) => (
                  <div key={p.name} className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <code className="font-mono font-medium text-night">{p.name}</code>
                      <span className="text-xs text-faint">{p.in}</span>
                      <span className="font-mono text-xs text-emerald">{p.type}</span>
                      {p.required && <span className="text-xs font-medium text-coral">required</span>}
                    </div>
                    <p className="mt-1 text-sm text-muted">{p.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div>
            <p className="mb-2 text-[13px] font-medium text-night">Returns</p>
            <p className="rounded-2xl bg-wash px-4 py-3 font-mono text-[12.5px] leading-relaxed text-night/80">{e.returns}</p>
          </div>
        </div>

        <div className="space-y-3">
          <CodeTabs tabs={samples(e)} />
          {e.tryPath && (
            <div className="overflow-hidden rounded-2xl bg-night">
              <div className="flex items-center justify-between border-b border-white/8 px-3 py-2">
                <span className="text-xs font-medium text-foam/60">Live response</span>
                <div className="flex items-center gap-3">
                  {result && 'ms' in result && (
                    <span className="flex items-center gap-1 text-xs text-foam/50 tnum">
                      {'status' in result && (
                        <span className={cnm('mr-1 font-medium', result.status < 300 ? 'text-mint' : 'text-coral')}>{result.status}</span>
                      )}
                      <Timer className="size-3" />
                      {result.ms} ms
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={run}
                    disabled={busy}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-mint px-3 text-xs font-medium text-night transition-colors hover:bg-[#6fcaa5] disabled:opacity-60"
                  >
                    <Play className="size-3 fill-current" /> {busy ? 'Calling…' : result ? 'Run again' : 'Try it'}
                  </button>
                </div>
              </div>
              {!result && <p className="px-4 py-6 text-sm text-foam/40">Calls the real API with a sample token. No key needed.</p>}
              {result && 'body' in result && <JsonView value={result.body} />}
              {result && 'image' in result && <img src={result.image} alt="Rendered card" className="w-full" />}
              {result && 'error' in result && <p className="px-4 py-6 text-sm text-coral">{result.error}</p>}
            </div>
          )}
        </div>
      </div>
    </article>
  )
}
