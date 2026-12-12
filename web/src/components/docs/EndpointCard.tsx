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

