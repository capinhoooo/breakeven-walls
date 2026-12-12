import { useMemo, useState } from 'react'
import type { Bucket, Candle, Wall } from '@/lib/api'
import { fmtPct, fmtPrice } from '@/utils/num'

const W = 960
const H = 440
const PLOT_R = 748
const HIST_L = 772
const PAD_T = 20
const PAD_B = 28
const MAX_CANDLES = 120
const MAX_CANDLE_W = 14

interface Props {
  candles: Candle[]
  buckets: Bucket[]
  walls: Wall[]
  price: number
  float: number
}

