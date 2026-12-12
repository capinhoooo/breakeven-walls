import { Link, useRouter } from '@tanstack/react-router'
import { Container, buttonClass } from '@/components/elements/ui'

export default function ErrorPage({ reset }: { error?: Error; reset?: () => void }) {
  const router = useRouter()
  return (
    <Container className="pt-40 pb-24 text-center">
      <img src="/art/brick.svg" alt="" className="mx-auto h-28" />
      <h1 className="mt-8 text-4xl font-semibold tracking-[-0.04em]">Something tripped over a brick</h1>
      <p className="mx-auto mt-3 max-w-md text-muted">We couldn’t load this page. The data service may be busy for a moment. Try again, or head back home.</p>
      <div className="mt-8 flex justify-center gap-3">
        <button type="button" onClick={() => (reset ? reset() : router.invalidate())} className={buttonClass('primary')}>
          Try again
        </button>
        <Link to="/" className={buttonClass('soft')}>Home</Link>
      </div>
    </Container>
  )
}

export function NotFoundPage() {
  return (
    <Container className="pt-40 pb-24 text-center">
      <img src="/art/magnifier.svg" alt="" className="mx-auto h-28" />
      <h1 className="mt-8 text-4xl font-semibold tracking-[-0.04em]">Nothing behind this wall</h1>
      <p className="mx-auto mt-3 max-w-md text-muted">This page doesn’t exist. The tokens and the study are a click away.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link to="/" hash="tokens" className={buttonClass('primary')}>Browse tokens</Link>
        <Link to="/study" className={buttonClass('soft')}>Read the study</Link>
      </div>
    </Container>
  )
}
