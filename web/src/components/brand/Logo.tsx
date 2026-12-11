import { cnm } from '@/utils/style'

type Tone = 'ink' | 'light'

const tones: Record<Tone, { wall: string; head: string; eye: string; text: string }> = {
  ink: { wall: '#0E3B2E', head: '#5EBE97', eye: '#0E3B2E', text: 'text-night' },
  light: { wall: '#5EBE97', head: '#2E7D5B', eye: '#D6F7E8', text: 'text-foam' },
}

/** A friend peeking over a brick: supply waiting behind its break-even wall. */
export function LogoMark({ tone = 'ink', className }: { tone?: Tone; className?: string }) {
  const c = tones[tone]
  return (
    <svg viewBox="0 0 128 108" fill="none" aria-hidden className={cnm('h-7 w-auto', className)}>
      <g className="animate-peek">
        <path d="M22 54a42 42 0 0 1 84 0" stroke={c.head} strokeWidth="13" strokeLinecap="round" />
        <circle cx="48" cy="38" r="9" fill={c.eye} />
        <circle cx="80" cy="38" r="9" fill={c.eye} />
      </g>
      <rect x="6.5" y="58.5" width="115" height="43" rx="12" stroke={c.wall} strokeWidth="13" />
      <path d="M64 59v42" stroke={c.wall} strokeWidth="13" />
    </svg>
  )
}

export function Logo({ tone = 'ink', className }: { tone?: Tone; className?: string }) {
  return (
    <span className={cnm('inline-flex items-center gap-2', className)}>
      <LogoMark tone={tone} />
      <span className={cnm('font-display text-[19px] font-semibold tracking-[-0.04em]', tones[tone].text)}>
        breakeven<span className="text-mint">.</span>walls
      </span>
    </span>
  )
}
