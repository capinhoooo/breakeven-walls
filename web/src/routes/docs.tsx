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

