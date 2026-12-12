import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import AnimateComponent from '@/components/elements/AnimateComponent'
import { Card, Container, Eyebrow, H2, buttonClass } from '@/components/elements/ui'
import { LogoMark } from '@/components/brand/Logo'
import Leaderboard from '@/components/Leaderboard'
import Attribution from '@/components/Attribution'
import { PlaceboBars } from '@/components/charts/StudyCharts'
import { leaderboardQuery, studyQuery } from '@/lib/queries'
import { fmtCompact, fmtDate, fmtLift, fmtPct, fmtUsd, fmtX } from '@/utils/num'
import { CaseCard } from '@/components/CaseFiles'
import { cnm } from '@/utils/style'

export const Route = createFileRoute('/')({
  loader: ({ context }) =>
    Promise.all([context.queryClient.ensureQueryData(leaderboardQuery), context.queryClient.ensureQueryData(studyQuery)]),
  component: HomePage,
})

