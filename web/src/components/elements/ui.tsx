import { cnm } from '@/utils/style'

export function Container({ className, children, wide }: { className?: string; children: React.ReactNode; wide?: boolean }) {
  return <div className={cnm('mx-auto w-full px-5', wide ? 'max-w-[1082px]' : 'max-w-[1024px]', className)}>{children}</div>
}

export function Eyebrow({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return <p className={cnm('mb-3 text-[13px] font-medium', dark ? 'text-mint' : 'text-emerald')}>{children}</p>
}

export function H2({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h2 className={cnm('text-[34px] leading-[1.08] font-semibold tracking-[-0.035em] text-balance md:text-[44px]', className)}>
      {children}
    </h2>
  )
}

const btn = {
  primary: 'bg-night text-white hover:bg-forest',
  mint: 'bg-mint text-night hover:bg-[#6fcaa5]',
  soft: 'bg-foam/70 text-forest hover:bg-foam',
  ghost: 'bg-white/10 text-white hover:bg-white/15',
} as const

export const buttonClass = (variant: keyof typeof btn = 'primary', className?: string) =>
  cnm('inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[16px] font-medium tracking-[-0.01em] transition-colors', btn[variant], className)

export function TokenAvatar({ src, symbol, size = 36 }: { src: string | null; symbol: string | null; size?: number }) {
  return src ? (
    <img src={src} alt="" width={size} height={size} loading="lazy" className="shrink-0 rounded-full bg-wash object-cover" style={{ width: size, height: size }} />
  ) : (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-foam font-display text-sm font-semibold text-forest"
      style={{ width: size, height: size }}
    >
      {(symbol ?? '?').slice(0, 1)}
    </span>
  )
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cnm('rounded-3xl bg-wash p-6', className)}>{children}</div>
}
