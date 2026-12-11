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

