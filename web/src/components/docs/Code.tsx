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

