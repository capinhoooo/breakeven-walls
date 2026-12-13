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

