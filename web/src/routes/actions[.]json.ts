import { createFileRoute } from '@tanstack/react-router'
import { API_URL } from '@/lib/api'

// Solana Actions: actions.json lives on the website's domain and maps page URLs to Action APIs,
// so a shared /token/<mint> link unfurls as a blink. Headers match @solana/actions createActionHeaders.
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids',
  'Access-Control-Expose-Headers': 'X-Action-Version, X-Blockchain-Ids',
  'X-Action-Version': '2.4',
  'X-Blockchain-Ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
}

const rules = () => ({
  rules: [
    { pathPattern: '/token/*', apiPath: `${API_URL}/api/actions/walls/*` },
    { pathPattern: '/api/actions/**', apiPath: `${API_URL}/api/actions/**` },
  ],
})

export const Route = createFileRoute('/actions.json')({
  server: {
    handlers: {
      GET: () => Response.json(rules(), { headers }),
      OPTIONS: () => new Response(null, { status: 204, headers }),
    },
  },
})
