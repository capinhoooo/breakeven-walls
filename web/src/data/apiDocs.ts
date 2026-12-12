export const SAMPLE = {
  mint: '3giek4YMpTKQn214YoNL31Xf5cE7o8ePP7Ekg6W6pump',
  wallet: 'EviWc5PDgEYQURUg7KFtBKULSzoNT8o33oJzS6Ru7eYj',
  week: '2026-W50',
}

export type Method = 'GET' | 'POST'

export interface Param {
  name: string
  in: 'path' | 'query' | 'body'
  type: string
  required?: boolean
  desc: string
}

export interface Endpoint {
  id: string
  method: Method
  path: string
  title: string
  desc: string
  params?: Param[]
  limit?: string
  /** Path with sample values; when set, the page can call it live. */
  tryPath?: string
  returns: string
  /** Not JSON (image or event stream); shown as a link or curl only. */
  raw?: 'image' | 'stream'
}

export interface Group {
  id: string
  title: string
  intro: string
  endpoints: Endpoint[]
}

const mint: Param = { name: 'mint', in: 'path', type: 'string', required: true, desc: 'Solana token mint address (base58).' }

export const groups: Group[] = [
  {
    id: 'tokens',
    title: 'Tokens and walls',
    intro: 'Curated tokens, their break-even walls, and the price data behind the chart.',
    endpoints: [
      {
        id: 'list-tokens',
        method: 'GET',
        path: '/token',
        title: 'List tokens',
        desc: 'Every curated token with its latest full snapshot: the nearest wall above price, its size, and how strongly holders sell at break-even. Tokens whose trade history is still loading report historyComplete: false and hide their wall.',
        tryPath: '/token',
        returns: 'Array of { mint, symbol, name, imageUrl, launchpad, firstPoolAt, holderCount, tradeCount, historyComplete, snapshotId, snapshotAt, coverage, nearestWall, nearestSellUsd, strength }',
      },
      {
        id: 'get-token',
        method: 'GET',
        path: '/token/:mint',
        title: 'Token details',
        desc: 'Token metadata, its top pools by liquidity, and the five most recent snapshots with their hashes and attestations.',
        params: [mint],
        tryPath: `/token/${SAMPLE.mint}`,
        returns: '{ token: { mint, symbol, name, decimals, supplyRaw, holderCount, firstPoolAt, pools[] }, snapshots[] }',
      },
      {
        id: 'get-walls',
        method: 'GET',
        path: '/token/:mint/walls',
        title: 'Walls snapshot',
        desc: 'The full reconstruction: supply by break-even price, the walls, sell strength at break-even with its confidence interval, expected selling per wall (sellPressure), validation against CoinGecko top traders, the walls backtest with its largest real wall touches (wallTest.caseFiles), and every source call with its hash. This payload is exactly what gets hashed and attested.',
        params: [
          mint,
          { name: 'mode', in: 'query', type: 'auto | full | sampled', desc: 'auto (default) serves the full reconstruction when one exists, otherwise a fresh top-wallet sample. full returns 404 if no reconstruction exists.' },
        ],
        limit: '20 per minute',
        tryPath: `/token/${SAMPLE.mint}/walls?mode=full`,
        returns: '{ id, sha256, attestation, historyComplete, distribution, strength, sellPressure, validation, wallTest, completeness, reconciliation, sources[] }',
      },
      {
        id: 'get-ohlcv',
        method: 'GET',
        path: '/token/:mint/ohlcv',
        title: 'Price candles',
        desc: 'Candles from the token’s most liquid pool, priced in the token even when it sits on the quote side. Hour candles are aggregated to 4 hours, the same unit the study uses.',
        params: [mint, { name: 'tf', in: 'query', type: 'day | hour', desc: 'Timeframe. Defaults to day.' }],
        tryPath: `/token/${SAMPLE.mint}/ohlcv?tf=day`,
        returns: '{ pool, dex, candles: [{ time, open, high, low, close, volume }], source: { path, sha256 } }',
      },
      {
        id: 'get-holders-chart',
        method: 'GET',
        path: '/token/:mint/holders-chart',
        title: 'Holder count history',
        desc: 'Holder count over time since launch, straight from CoinGecko’s historical holders endpoint. Needs a paid CoinGecko key on the server; without one it returns 503 READ_ONLY.',
        params: [mint],
        tryPath: `/token/${SAMPLE.mint}/holders-chart`,
        returns: '{ points: [[isoDate, holders]], source }',
      },
      {
        id: 'get-estimate',
        method: 'GET',
        path: '/token/:mint/estimate',
        title: 'Reconstruction estimate',
        desc: 'Rough lifetime trade count and CoinGecko credit cost to rebuild a token you name, from its 24-hour activity. Tells you whether an on-demand reconstruction is allowed.',
        params: [mint],
        limit: '20 per minute',
        tryPath: `/token/${SAMPLE.mint}/estimate`,
        returns: '{ ageDays, estTrades, estCredits, maxCredits, allowed }',
      },
      {
        id: 'post-reconstruct',
        method: 'POST',
        path: '/token/:mint/reconstruct',
        title: 'Queue a reconstruction',
        desc: 'Ask for a full rebuild of any Solana token. Capped by a per-IP limit, a global daily cap, and a credit ceiling per token. The rebuild runs within a minute or two, then the walls endpoint serves the full, attested snapshot.',
        params: [mint],
        limit: '3 per hour',
        returns: '{ state: "queued" | "running" | "done" | "capped", queued, estimate? }',
      },
    ],
  },
  {
    id: 'wallets',
    title: 'Wallets',
    intro: 'Where a single wallet stands against a token’s walls.',
    endpoints: [
      {
        id: 'get-wallet-basis',
        method: 'GET',
        path: '/wallet/:address/basis/:mint',
        title: 'Wallet break-even',
        desc: 'A wallet’s average cost for a token and how it compares with everyone else. Uses our reconstruction when the wallet traded the token, otherwise CoinGecko’s wallet PnL. basisSource says which one you got.',
        params: [{ name: 'address', in: 'path', type: 'string', required: true, desc: 'Wallet address.' }, mint],
        limit: '30 per minute',
        tryPath: `/wallet/${SAMPLE.wallet}/basis/${SAMPLE.mint}`,
        returns: '{ address, mint, ours: { qty, basis, buys, sells, firstBuyAt }, basis, basisSource, price, deeperPct, snapshotId, sources[] }',
      },
    ],
  },
  {
    id: 'study',
    title: 'Study and reports',
    intro: 'The pooled study across all validated tokens, and the weekly reports that pin it on Solana.',
    endpoints: [
      {
        id: 'get-study',
        method: 'GET',
        path: '/reports/study',
        title: 'Pooled study',
        desc: 'Computed live over the latest snapshot of every curated token; on-demand rebuilds are not pooled. Tokens that fail validation or have an incomplete history are listed in excluded with the reason. The headline is excessOverPlacebo: selling at the real break-even beyond a fake level 20% lower.',
        tryPath: '/reports/study',
        returns: '{ tokens, ratio, ci, placebo, excessOverPlacebo, jumpAtBreakEven, wallTest, schedule[], perToken[], excluded[], gate, snapshots[] }',
      },
      {
        id: 'get-report-latest',
        method: 'GET',
        path: '/reports/latest',
        title: 'Latest weekly report',
        desc: 'The most recent weekly report: plain-language summary, the study, the biggest walls near price, and the hashes of every snapshot it used.',
        tryPath: '/reports/latest',
        returns: '{ week, payload: { summary[], study, nearWalls[], inputs[] }, sha256, attestation, attestTx }',
      },
      {
        id: 'get-report-week',
        method: 'GET',
        path: '/reports/:week',
        title: 'Report by week',
        desc: 'A specific ISO week’s report.',
        params: [{ name: 'week', in: 'path', type: 'string', required: true, desc: 'ISO week, like 2026-W50.' }],
        tryPath: `/reports/${SAMPLE.week}`,
        returns: 'Same shape as the latest report.',
      },
      {
        id: 'list-reports',
        method: 'GET',
        path: '/reports',
        title: 'List reports',
        desc: 'Up to 52 weeks of reports with their hashes and attestations.',
        tryPath: '/reports',
        returns: 'Array of { week, sha256, attestation, createdAt }',
      },
    ],
  },
  {
    id: 'proof',
    title: 'Snapshots and proof',
    intro: 'Every snapshot is canonical JSON, hashed with SHA-256 and attested with the Solana Attestation Service.',
    endpoints: [
      {
        id: 'get-snapshot',
        method: 'GET',
        path: '/snapshot/:id',
        title: 'Snapshot',
        desc: 'A stored snapshot exactly as it was hashed, including its payload, hash, attestation address and transaction.',
        params: [{ name: 'id', in: 'path', type: 'string', required: true, desc: 'Snapshot id, from the walls or token endpoints.' }],
        returns: '{ id, mint, method, day, coverage, payload, sha256, attestation, attestTx, createdAt }',
      },
      {
        id: 'verify-snapshot',
        method: 'GET',
        path: '/snapshot/:id/verify',
        title: 'Verify a snapshot',
        desc: 'Recomputes the hash from the stored payload and reads the attestation back from Solana. payloadMatches means the data is unchanged; onchainMatches means the chain agrees.',
        params: [{ name: 'id', in: 'path', type: 'string', required: true, desc: 'Snapshot id.' }],
        limit: '20 per minute',
        returns: '{ storedSha256, recomputedSha256, payloadMatches, attestation, attestTx, cluster, onchainSha256, onchainMatches }',
      },
    ],
  },
  {
    id: 'cards',
    title: 'Share cards',
    intro: 'PNG images rendered on the server, ready for social previews.',
    endpoints: [
      {
        id: 'og-token',
        method: 'GET',
        path: '/og/token/:mint.png',
        title: 'Token card',
        desc: 'A 1200 × 630 card with the token’s walls and its sell strength at break-even.',
        params: [mint],
        limit: '60 per minute',
        tryPath: `/og/token/${SAMPLE.mint}.png`,
        returns: 'image/png',
        raw: 'image',
      },
      {
        id: 'og-you',
        method: 'GET',
        path: '/og/token/:mint/you/:address.png',
        title: 'Personal card',
        desc: 'The same card with one wallet’s break-even drawn on it. Only reachable with the short-lived signed link that the Solana Action hands out after the wallet signs a message.',
        params: [
          mint,
          { name: 'address', in: 'path', type: 'string', required: true, desc: 'Wallet address.' },
          { name: 'exp', in: 'query', type: 'number', required: true, desc: 'Expiry, from the signed link.' },
          { name: 't', in: 'query', type: 'string', required: true, desc: 'Signature, from the signed link.' },
        ],
        limit: '20 per minute',
        returns: 'image/png, or 403 when the link is missing or expired',
        raw: 'image',
      },
    ],
  },
  {
    id: 'live',
    title: 'Live tape',
    intro: 'Trades from CoinGecko’s WebSocket, each one tagged by where it lands against the seller’s own break-even.',
    endpoints: [
      {
        id: 'live-status',
        method: 'GET',
        path: '/live',
        title: 'Live status',
        desc: 'Which tokens are on the live tape, the break-even band (±5%), and stream counters.',
        tryPath: '/live',
        returns: '{ mints[], breakevenBand, stream: { messages, events, pools, paused } }',
      },
      {
        id: 'live-token',
        method: 'GET',
        path: '/live/:mint',
        title: 'Recent live trades',
        desc: 'The latest classified trades for one token. 404 when the token is not on the live tape.',
        params: [mint],
        returns: '{ mint, breakevenBand, recent[], stats }',
      },
      {
        id: 'live-stream',
        method: 'GET',
        path: '/live/:mint/stream',
        title: 'Stream live trades',
        desc: 'Server-sent events, one trade event per trade. Up to 3 open streams per IP; slow readers are dropped instead of buffered.',
        params: [mint],
        limit: '10 connects per minute',
        returns: 'text/event-stream with event: trade',
        raw: 'stream',
      },
    ],
  },
  {
    id: 'actions',
    title: 'Solana Actions',
    intro: 'A Blink that shows any wallet its own break-even after it signs a free message. Follows the Solana Actions spec (version 2.4).',
    endpoints: [
      {
        id: 'action-get',
        method: 'GET',
        path: '/api/actions/walls/:mint',
        title: 'Action metadata',
        desc: 'The Blink’s card: title, icon, and two actions, a message to sign and a link to the full walls.',
        params: [mint],
        limit: '120 per minute',
        tryPath: `/api/actions/walls/${SAMPLE.mint}`,
        returns: 'ActionGetResponse { type: "action", icon, title, description, label, links.actions[] }',
      },
      {
        id: 'action-sign',
        method: 'POST',
        path: '/api/actions/walls/:mint/sign',
        title: 'Request a signature',
        desc: 'Returns a sign-in style message for the wallet to sign. Nothing is sent on-chain and it costs nothing.',
        params: [mint, { name: 'account', in: 'body', type: 'string', required: true, desc: 'The wallet that will sign.' }],
        limit: '30 per minute',
        returns: '{ type: "message", data, state, links.next }',
      },
      {
        id: 'action-verify',
        method: 'POST',
        path: '/api/actions/walls/:mint/verify',
        title: 'Verify and reveal',
        desc: 'Checks the signature and that the request came from us, then returns a completed action with the wallet’s break-even and a personal card.',
        params: [
          mint,
          { name: 'account', in: 'body', type: 'string', required: true, desc: 'The signing wallet.' },
          { name: 'data', in: 'body', type: 'object', required: true, desc: 'The message data from the sign step.' },
          { name: 'signature', in: 'body', type: 'string', required: true, desc: 'Base58 signature of the message.' },
          { name: 'state', in: 'body', type: 'string', required: true, desc: 'The state from the sign step.' },
        ],
        limit: '30 per minute',
        returns: '{ type: "completed", icon, title, description }',
      },
      {
        id: 'actions-json',
        method: 'GET',
        path: '/actions.json',
        title: 'actions.json',
        desc: 'Maps website URLs to their Actions so Blink clients can unfurl links.',
        tryPath: '/actions.json',
        returns: '{ rules: [{ pathPattern, apiPath }] }',
      },
    ],
  },
  {
    id: 'launches',
    title: 'Launches',
    intro: 'New Solana tokens from CoinGecko’s OnchainNewToken stream.',
    endpoints: [
      {
        id: 'launches-recent',
        method: 'GET',
        path: '/launches/recent',
        title: 'Recent launches',
        desc: 'Newest launch events, optionally filtered by type. Tokens CoinGecko flags as NSFW are left out; live, each event appears once its token info has been checked (a few seconds).',
        params: [
          { name: 'type', in: 'query', type: 'launchpad_new | launchpad_graduated | dex_new', desc: 'Filter by event type.' },
          { name: 'limit', in: 'query', type: 'number', desc: '1 to 200. Defaults to 50.' },
        ],
        tryPath: '/launches/recent?limit=5',
        returns: 'Array of { type, mint, name, symbol, pool, fromPool, imageUrl, at }',
      },
      {
        id: 'launches-stats',
        method: 'GET',
        path: '/launches/stats',
        title: 'Launch counts',
        desc: 'Daily counts per event type, in UTC days.',
        params: [{ name: 'days', in: 'query', type: 'number', desc: '1 to 90. Defaults to 7.' }],
        tryPath: '/launches/stats?days=7',
        returns: '{ days, since, series: [{ day, launchpad_new, launchpad_graduated, dex_new }] }',
      },
    ],
  },
  {
    id: 'service',
    title: 'Service',
    intro: 'Is it up, and is it serving live or recorded data.',
    endpoints: [
      {
        id: 'health',
        method: 'GET',
        path: '/health',
        title: 'Health',
        desc: 'Database status, whether the server runs live or from recorded data, the attestation cluster, and the backfill queue.',
        tryPath: '/health',
        returns: '{ db, mode, attestationCluster, coingecko, backfill }',
      },
    ],
  },
]

export const errorCodes: [string, number, string][] = [
  ['INVALID_MINT', 400, 'The mint is not a valid Solana address.'],
  ['INVALID_ADDRESS', 400, 'A wallet address is not valid.'],
  ['INVALID_MODE', 400, 'mode must be auto, full or sampled.'],
  ['INVALID_TIMEFRAME', 400, 'tf must be day or hour.'],
  ['INVALID_WEEK', 400, 'week must look like 2026-W50.'],
  ['CARD_TOKEN', 403, 'The personal card link is missing or expired.'],
  ['NO_FULL_SNAPSHOT', 404, 'No reconstruction exists for this token yet.'],
  ['TOKEN_NOT_FOUND', 404, 'CoinGecko has no such token.'],
  ['NOT_FOUND', 404, 'No such route.'],
  ['TOO_LARGE', 422, 'The token’s history is too big for an on-demand rebuild.'],
  ['RATE_LIMITED', 429, 'Too many requests from your address; retry after the time in the message.'],
  ['DAILY_CAP', 429, 'The daily reconstruction limit is used up.'],
  ['LIVE_PER_IP', 429, 'Too many live streams open from your address.'],
  ['UPSTREAM_ERROR', 502, 'CoinGecko or Solana did not answer in time.'],
  ['READ_ONLY', 503, 'The server is serving recorded data only.'],
  ['LIVE_FULL', 503, 'The live tape is at capacity.'],
]
