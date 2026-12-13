import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { Logo } from '@/components/brand/Logo'
import { cnm } from '@/utils/style'
import { useGraduatesLive } from '@/lib/queries'

const explore = [
  { to: '/', hash: 'tokens', art: '/art/wall.svg', title: 'Walls', badge: '37 tokens', sub: 'Where holders wait to break even' },
  { to: '/study', hash: undefined, art: '/art/chart.svg', title: 'The study', badge: 'Weekly', sub: 'Does break-even trigger selling?' },
  { to: '/launches', hash: undefined, art: '/art/arrow.svg', title: 'Just graduated', badge: 'Live', sub: 'New tokens, walls from the first trade' },
  { to: '/docs', hash: undefined, art: '/art/coin.svg', title: 'API', badge: 'Free', sub: 'Walls, study and proofs as JSON' },
] as const

const pill = 'h-8 rounded-full px-4 text-sm font-[450] transition-colors'

export default function Navbar() {
  const [open, setOpen] = useState(false)
  const graduatesLive = useGraduatesLive()
  const [mobile, setMobile] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  // Mouse opens on hover; touch and keyboard still use the click toggle. The delay lets the pointer travel from the button to the panel.
  const hoverOpen = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    window.clearTimeout(closeTimer.current)
    setOpen(true)
  }
  const hoverClose = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    closeTimer.current = window.setTimeout(() => setOpen(false), 200)
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (setOpen(false), setMobile(false))
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
      window.clearTimeout(closeTimer.current)
    }
  }, [])

  const panel = open || mobile
  return (
    <header
      ref={ref}
      className={cnm(
        'fixed inset-x-0 top-0 z-50 transition-[background,box-shadow] duration-300',
        (scrolled || panel) && 'bg-white/85 shadow-[0_1px_0_var(--color-line)] backdrop-blur-xl',
      )}
    >
      <nav className="mx-auto flex h-[68px] max-w-[1082px] items-center justify-between px-5">
        <Link to="/" aria-label="Break-Even Walls home" onClick={() => (setOpen(false), setMobile(false))}>
          <Logo />
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          <button
            type="button"
            aria-expanded={open}
            // A pointer click (detail > 0) keeps it open, since hover already opened it; keyboard Enter toggles.
            onClick={(e) => setOpen((v) => (e.detail > 0 ? true : !v))}
            onPointerEnter={hoverOpen}
            onPointerLeave={hoverClose}
            className={cnm(pill, open ? 'bg-foam/70 text-night' : 'text-night/65 hover:bg-wash hover:text-night')}
          >
            Explore
          </button>
          <Link
            to="/study"
            className={cnm(pill, 'flex items-center text-night/65 hover:bg-wash hover:text-night')}
            activeProps={{ className: 'bg-wash text-night' }}
          >
            Study
          </Link>
          <Link
            to="/docs"
            className={cnm(pill, 'flex items-center text-night/65 hover:bg-wash hover:text-night')}
            activeProps={{ className: 'bg-wash text-night' }}
          >
            API docs
          </Link>
          <Link
            to="/"
            hash="tokens"
            className={cnm(pill, 'ml-2 flex items-center bg-night text-white hover:bg-forest')}
          >
            Find a wall
          </Link>
        </div>

        <button
          type="button"
          className="grid size-9 place-items-center rounded-full text-night hover:bg-wash md:hidden"
          aria-label={mobile ? 'Close menu' : 'Open menu'}
          aria-expanded={mobile}
          onClick={() => setMobile((v) => !v)}
        >
          {mobile ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </nav>

      {panel && (
        <div className="mx-auto max-w-[1082px] px-5 pb-4" onPointerEnter={hoverOpen} onPointerLeave={hoverClose}>
          <div className={cnm('grid gap-3 sm:grid-cols-2', graduatesLive ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
            {explore.filter((item) => graduatesLive || item.to !== '/launches').map((item) => (
              <Link
                key={item.title}
                to={item.to}
                hash={item.hash}
                onClick={() => (setOpen(false), setMobile(false))}
                className="group flex items-center gap-3 rounded-2xl border border-line bg-white p-3 transition-colors hover:border-mint/60 hover:bg-wash"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-foam/60">
                  <img src={item.art} alt="" className="size-8 object-contain" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-[15px] font-medium text-night">
                    {item.title}
                    <span className="rounded-md bg-foam px-1.5 py-px text-[11px] font-medium text-emerald">{item.badge}</span>
                  </span>
                  <span className="block truncate text-sm text-muted">{item.sub}</span>
                </span>
              </Link>
            ))}
          </div>
          <div className="mt-3 flex gap-2 md:hidden">
            <Link to="/study" onClick={() => setMobile(false)} className={cnm(pill, 'flex items-center bg-wash text-night')}>
              Study
            </Link>
            <Link to="/docs" onClick={() => setMobile(false)} className={cnm(pill, 'flex items-center bg-wash text-night')}>
              API docs
            </Link>
          </div>
        </div>
      )}
    </header>
  )
}
