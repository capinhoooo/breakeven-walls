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

