import { Link } from '@tanstack/react-router'
import { Logo } from '@/components/brand/Logo'
import { useGraduatesLive } from '@/lib/queries'

export default function Footer() {
  const graduatesLive = useGraduatesLive()
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-[1024px] gap-10 px-5 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-xs text-sm text-muted">
            Supply waiting to break even on Solana tokens, rebuilt from every trade and hashed on-chain so anyone can check it.
          </p>
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-medium text-night">Explore</p>
          <Link to="/" hash="tokens" className="block text-muted hover:text-night">Walls</Link>
          <Link to="/study" className="block text-muted hover:text-night">The study</Link>
          {graduatesLive && <Link to="/launches" className="block text-muted hover:text-night">Just graduated</Link>}
          <Link to="/study" hash="proof" className="block text-muted hover:text-night">Proof on Solana</Link>
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-medium text-night">Build</p>
          <Link to="/docs" className="block text-muted hover:text-night">API docs</Link>
          <Link to="/docs" hash="verify" className="block text-muted hover:text-night">Verify a snapshot</Link>
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="block text-muted hover:text-night">Powered by CoinGecko API</a>
          <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer" className="block text-muted hover:text-night">On-chain data provided by GeckoTerminal</a>
          <a href="https://attest.solana.com" target="_blank" rel="noreferrer" className="block text-muted hover:text-night">Solana Attestation Service</a>
        </div>
      </div>
      <div className="mx-auto flex max-w-[1024px] flex-wrap justify-between gap-2 px-5 pb-10 text-xs text-faint">
        <span>Research, not financial advice.</span>
        <span>Built for the CoinGecko API x Superteam hackathon.</span>
      </div>
    </footer>
  )
}
