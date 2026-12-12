import { cnm } from '@/utils/style'

/** Approved CoinGecko attribution, plus the KIT rule that computed numbers are labelled as ours. */
export default function Attribution({ className, computed = true }: { className?: string; computed?: boolean }) {
  return (
    <p className={cnm('flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint', className)}>
      <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer" className="hover:text-night">
        On-chain data provided by GeckoTerminal
      </a>
      <span aria-hidden>·</span>
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="hover:text-night">
        Powered by CoinGecko API
      </a>
      {computed && (
        <>
          <span aria-hidden>·</span>
          <span>Walls, scores and labels are computed by Break-Even Walls, not CoinGecko fields.</span>
        </>
      )}
    </p>
  )
}
