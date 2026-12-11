import { useEffect, useRef, useCallback } from 'react'
import { useTheme } from '@/providers/ThemeProvider'

interface Cell {
  x: number
  y: number
  row: number
  col: number
  size: number
  targetOpacity: number
  currentOpacity: number
  accentAmount: number
  phase: number
  speed: number
}

interface ModularGridProps {
  columns?: number
  rows?: number
  gap?: number
  className?: string
}

