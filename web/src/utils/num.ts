/** Memecoin prices span many zeros: $0.0₄1234 style for tiny values. */
export function fmtPrice(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return '–'
  if (p >= 1) return `$${p.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  if (p >= 0.01) return `$${p.toFixed(4)}`
  const zeros = Math.ceil(-Math.log10(p)) - 1
  const digits = Math.round(p * 10 ** (zeros + 4)).toString().replace(/0+$/, '') || '0'
  const sub = String(zeros).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[+d]!)
  return `$0.0${sub}${digits}`
}

export const fmtPct = (v: number | null | undefined, digits = 1) =>
  v == null || !Number.isFinite(v) ? '–' : `${v.toFixed(digits)}%`

export const fmtX = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? '–' : `${v.toFixed(digits)}x`

export const fmtCompact = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? '–' : Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

/** "$12.3K" style dollars. */
export const fmtUsd = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? '–' : v < 1000 ? `$${Math.round(v)}` : `$${fmtCompact(v)}`

/** "+27%" from a ratio of 1.27. */
export const fmtLift = (ratio: number | null | undefined) =>
  ratio == null ? '–' : `${ratio >= 1 ? '+' : '−'}${Math.abs((ratio - 1) * 100).toFixed(0)}%`

export const shortAddr = (a: string, n = 4) => `${a.slice(0, n)}…${a.slice(-n)}`

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '–'

/** "12.35%" for inline styles: rounded so server and browser render identical attributes (no hydration mismatch). */
export const cssPct = (v: number) => `${Math.round(v * 100) / 100}%`
