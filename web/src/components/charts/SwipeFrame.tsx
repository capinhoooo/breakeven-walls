import { useEffect, useRef } from 'react'

/**
 * Keeps a wide chart readable on phones: below md it holds a minimum width inside a sideways-swipeable frame,
 * opened at the right edge where the latest candles and today's price are. Desktop is unchanged.
 */
export default function SwipeFrame({ children, minWidth = 680 }: { children: React.ReactNode; minWidth?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [children])
  return (
    <div ref={ref} className="overflow-x-auto overscroll-x-contain md:overflow-visible" data-lenis-prevent>
      <div className="md:!min-w-0" style={{ minWidth }}>
        {children}
      </div>
    </div>
  )
}
