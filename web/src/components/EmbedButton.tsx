import { useEffect, useRef, useState } from 'react'
import { Code2 } from 'lucide-react'
import { buttonClass } from '@/components/elements/ui'
import { CopyButton } from '@/components/docs/Code'

/** Copyable iframe snippet for writers who want the live chart in an article. */
export default function EmbedButton({ mint }: { mint: string }) {
  const [open, setOpen] = useState(false)
  const [origin, setOrigin] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setOrigin(window.location.origin)
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const code = `<iframe src="${origin}/embed/${mint}" width="100%" height="560" style="border:0;border-radius:16px" loading="lazy" title="Break-even walls"></iframe>`

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={buttonClass('soft', 'h-10 px-4 text-sm')}>
        <Code2 className="size-4" /> Embed
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-[min(420px,90vw)] rounded-2xl bg-night p-4 text-white shadow-xl">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Embed this chart</p>
            <CopyButton text={code} />
          </div>
          <p className="mt-1 text-xs text-foam/60">Paste into any article or dashboard. It stays live as walls update.</p>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-white/5 p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap break-all text-foam/90">{code}</pre>
          <a href={`/embed/${mint}`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs text-mint hover:underline">
            Preview
          </a>
        </div>
      )}
    </div>
  )
}
