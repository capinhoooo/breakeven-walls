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

