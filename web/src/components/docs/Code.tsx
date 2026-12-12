import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cnm } from '@/utils/style'

const MAX_ITEMS = 3
const MAX_STR = 90

export function CopyButton({ text, className }: { text: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      aria-label="Copy"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }
      className={cnm('grid size-8 place-items-center rounded-lg text-foam/60 transition-colors hover:bg-white/10 hover:text-white', className)}
    >
      {done ? <Check className="size-4 text-mint" /> : <Copy className="size-4" />}
    </button>
  )
}

/** Tabbed code sample on a dark panel. */
export function CodeTabs({ tabs }: { tabs: { label: string; code: string }[] }) {
  const [i, setI] = useState(0)
  const tab = tabs[i]!
  return (
    <div className="overflow-hidden rounded-2xl bg-night">
      <div className="flex items-center justify-between border-b border-white/8 px-2">
        <div className="flex">
          {tabs.map((t, j) => (
            <button
              key={t.label}
              type="button"
              onClick={() => setI(j)}
              className={cnm('px-3 py-2.5 text-xs font-medium transition-colors', j === i ? 'text-mint' : 'text-foam/50 hover:text-foam')}
            >
              {t.label}
            </button>
          ))}
        </div>
        <CopyButton text={tab.code} />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-foam/90">
        <code>{tab.code}</code>
      </pre>
    </div>
  )
}

