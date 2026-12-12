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

