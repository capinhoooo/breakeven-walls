<div align="center">

<img src="public/favicon.svg" alt="Break-Even Walls" width="96" height="96" />

# Break-Even Walls: web

**The site people read: walls per token in dollars, real case files, the study, graduates, embeds and a verifiable proof for every number.**

![Framework](https://img.shields.io/badge/TanStack%20Start-1.149-111111)
![React](https://img.shields.io/badge/React-19.2-111111)
![Tailwind](https://img.shields.io/badge/Tailwind-4.1-111111)
![SSR](https://img.shields.io/badge/render-SSR%20via%20Nitro-111111)

[Project README](../README.md) · [Backend README](../backend/README.md)

</div>

TanStack Start (React 19, TanStack Router and Query, Tailwind 4, HeroUI, GSAP and Lenis), server-rendered through Nitro. The web app never calls CoinGecko and never holds a key: every number comes from the Break-Even Walls backend, which gets it from CoinGecko and Solana.

## Pages

| Route | What a visitor sees | Code |
|-|-|-|
| `/` | The finding in one line, the leaderboard of walls near price, the featured real case ($DCTY: $588K sold at 7.9x the usual pace) | [`routes/index.tsx`](src/routes/index.tsx), [`Leaderboard.tsx`](src/components/Leaderboard.tsx) |
| `/token/{mint}` | A plain-English verdict, price chart with walls, walls list with "~$X likely sold", case files, holder history, wallet check, live tape, sources and proof | [`routes/token/$mint.tsx`](src/routes/token/$mint.tsx), [`WallChart.tsx`](src/components/charts/WallChart.tsx), [`CaseFiles.tsx`](src/components/CaseFiles.tsx) |
| `/study` | The pooled study: supply sold at vs below break-even, placebo levels, the wall test, per-token CIs, exclusions | [`routes/study.tsx`](src/routes/study.tsx), [`StudyCharts.tsx`](src/components/charts/StudyCharts.tsx) |
| `/launches` | New launchpad graduations with logos, each one click from a full rebuild | [`routes/launches.tsx`](src/routes/launches.tsx) |
| `/docs` | Full API reference with live "Try it" calls, and an in-browser SHA-256 check against Solana | [`routes/docs.tsx`](src/routes/docs.tsx), [`data/apiDocs.ts`](src/data/apiDocs.ts), [`lib/canonical.ts`](src/lib/canonical.ts) |
| `/embed/{mint}` | A frameable live wall chart for articles and newsletters | [`routes/embed/$mint.tsx`](src/routes/embed/$mint.tsx), [`EmbedButton.tsx`](src/components/EmbedButton.tsx) |
| `/actions.json` | Maps `/token/{mint}` to the backend's Solana Action so token links unfurl as Blinks | [`routes/actions[.]json.ts`](src/routes/actions[.]json.ts) |

## How CoinGecko data is shown

- Every page and embed carries the attribution ("On-chain data provided by GeckoTerminal", "Powered by CoinGecko API") and says that walls, scores and labels are computed by Break-Even Walls ([`Attribution.tsx`](src/components/Attribution.tsx)).
- The sources panel on each token page lists the CoinGecko endpoint behind each number and its response hash ([`SourcesPanel.tsx`](src/components/SourcesPanel.tsx)).
- Without a paid key the backend serves recorded walls; the token page and graduates page say so, and live charts still update through GeckoTerminal.

## How Solana shows up

- **Verify.** Each snapshot links to its attestation on Solana Explorer, and `/docs` re-hashes the payload in the browser with Web Crypto ([`canonical.ts:15`](src/lib/canonical.ts#L15)).
- **Wallet check.** Paste a Solana address, or press "Try a real holder", to place that wallet's cost on the walls ([`$mint.tsx:411`](src/routes/token/$mint.tsx#L411)).
- **Blinks.** `actions.json` makes token links open the "Show my break-even" Action in any Blink client.

## Run it

```bash
bun install
cp .env.example .env      # VITE_API_URL=http://localhost:3700
bun run dev               # http://localhost:3200
bun run build             # production build (Nitro output)
```

| Variable | Notes |
|-|-|
| `VITE_API_URL` | Backend URL, baked in at build time |
| `SSR_SHARED_SECRET` | Server-only. Same value as in `backend/.env`, so server-rendered requests are rate-limited per visitor rather than as one IP |

Live at https://breakeven-walls.netlify.app. Deploys on Netlify from `web/netlify.toml` (`NITRO_PRESET=netlify`), or on Vercel with root `web/` and no extra config.

## Details worth knowing

- **Security headers.** CSP `frame-ancestors 'none'` on every route except `/embed/*` ([`vite.config.ts`](vite.config.ts)). Nothing with a `VITE_` prefix is secret.
- **Phone width.** Every page is checked at 390px with no sideways scroll. The price chart keeps a readable width inside a swipeable frame that opens on the latest candles ([`SwipeFrame.tsx`](src/components/charts/SwipeFrame.tsx)).
- **No hydration drift.** Chart coordinates and inline percentages are rounded so server and browser render the same markup ([`utils/num.ts`](src/utils/num.ts)).
- **API client.** Typed fetchers and query options in [`lib/api.ts`](src/lib/api.ts) and [`lib/queries.ts`](src/lib/queries.ts).
