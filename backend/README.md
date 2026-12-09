<div align="center">

<img src="../web/public/favicon.svg" alt="Break-Even Walls" width="96" height="96" />

# Break-Even Walls: backend

**The engine that rebuilds every Solana holder's cost from CoinGecko trades, finds the walls, measures break-even selling, and attests every snapshot on Solana.**

![Runtime](https://img.shields.io/badge/runtime-Bun%201.4-111111)
![API](https://img.shields.io/badge/API-Fastify%205-111111)
![DB](https://img.shields.io/badge/db-Postgres%20%2B%20Prisma%207-111111)
![SAS](https://img.shields.io/badge/Solana-SAS%20%2B%20Actions-111111)
![Tests](https://img.shields.io/badge/tests-24%20passing-111111)

[Project README](../README.md) · [Web README](../web/README.md) · [API](#api) · [Method](#method-briefly)

</div>

Bun, Fastify 5 and Prisma 7 on Postgres. All walls, scores, coverage figures and studies are computed here. None of them are CoinGecko fields, and every CoinGecko response that feeds a snapshot is hashed into its `sources`.

## What it does

1. **Backfill** every trade of a token from `trades/range`, netted per transaction ([`trades.ts`](src/lib/walls/trades.ts)).
2. **Rebuild** each wallet's moving average cost ([`positions.ts`](src/lib/walls/positions.ts)) and give transferred tokens the sender's cost ([`transferBasis.ts`](src/lib/walls/transferBasis.ts)).
3. **Read balances** from Solana mainnet and remove pools, curves and burns from the float ([`holders.ts`](src/lib/solana/holders.ts), [`exclusions.ts`](src/lib/solana/exclusions.ts)).
4. **Find walls** and price them in dollars likely to sell ([`buckets.ts`](src/lib/walls/buckets.ts), [`snapshot.ts:174`](src/lib/walls/snapshot.ts#L174)).
5. **Measure** break-even selling with placebo levels and bootstrap CIs ([`strength.ts:107`](src/lib/walls/strength.ts#L107)), pool it into the study ([`report.ts:61`](src/lib/walls/report.ts#L61)) and backtest walls with no look-ahead ([`backtest.ts:74`](src/lib/walls/backtest.ts#L74)).
6. **Attest** each snapshot and weekly report on the Solana Attestation Service ([`attest.ts:168`](src/lib/solana/attest.ts#L168)).
7. **Serve** the JSON API, share cards ([`og/render.ts`](src/lib/og/render.ts)), the Solana Action ([`actionRoutes.ts`](src/routes/actionRoutes.ts)), the live tape and Telegram alerts ([`wallAlerts.ts`](src/lib/alerts/wallAlerts.ts)).

```mermaid
flowchart LR
  CG[CoinGecko REST and WebSocket] ==> CL[client.ts: tier routing, lanes, budgets]
  CL ==> BF[backfillWorker]
  BF ==> TR[(Trade table)]
  TR ==> SN[snapshotWorker: positions, balances, walls, strength, backtest]
  RPC[Solana mainnet RPC] ==> SN
  SN ==> SS[(Snapshot table)]
  SN ==> AT[attest.ts]
  AT ==> SAS[SAS on devnet]
  SS ==> RP[reportWorker: pooled study]
  SS ==> AL[alertWorker] ==> TG[Telegram]
  SS ==> API[Fastify routes] ==> WEB[Web, embeds, Blinks]
```

## Run it

```bash
docker compose up -d                      # Postgres 16 (from the repo root)
cd backend && bun install
cp .env.example .env                      # JWT_SECRET: openssl rand -hex 32
bun run db:push                           # create tables
bun run bundle:import                     # recorded results, hash-checked on import
bun run dev                               # http://localhost:3700, OpenAPI at /docs
```

No CoinGecko key is needed to run it. `/health` reports `apiTier` (`pro`, `demo` or `keyless`).

| Variable | Needed | Notes |
|-|-|-|
| `DATABASE_URL`, `JWT_SECRET` | yes | `JWT_SECRET` must be 32+ characters or the server refuses to start |
| `COINGECKO_API_KEY` | for live data | Analyst plan or higher for trades, holders, wallet PnL, megafilter and WebSocket |
| `COINGECKO_PLAN` | no | `demo` for a free Demo key (uses `api.coingecko.com`) |
| `SOLANA_RPC_URL` | no | Mainnet reads. The public RPC works; a private RPC is faster for large tokens |
| `SAS_CLUSTER`, `SAS_RPC_URL` | no | `devnet` by default |
| `ATTESTER_SECRET_KEY` | for new attestations | `bun run sas:keygen`, fund it on devnet, then `bun run sas:setup` |
| `SAS_KNOWN_CREDENTIALS` | no | Credentials whose attestations count as ours when verifying |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERTS_ENABLED` | for alerts | Bot from @BotFather, added to your channel |
| `TRUST_PROXY_HOPS` | behind a proxy | Default 0, so `X-Forwarded-For` cannot be spoofed |
| `SSR_SHARED_SECRET` | when deployed | Same value in `web/.env`, so server-rendered pages are limited per visitor |
| `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, `CORS_ORIGINS` | when deployed | Links in alerts, absolute URLs for Actions, allowed web origin |
| `USER_DAILY_CALLS`, `RECONSTRUCT_MAX_CREDITS`, `CREDIT_FLOOR`, `COINGECKO_MAX_RPM`, `MAX_TRADES_PER_TOKEN` | no | Budget guards (6,000 / 3,000 / 50,000 / by tier / 500,000) |
| `WORKERS_ENABLED`, `LAUNCH_FEED_ENABLED`, `LIVE_TAPE_MINTS`, `LIVE_TAPE_MAX_MSGS_PER_DAY` | no | Workers and streams |

Deploy: build [`Dockerfile`](Dockerfile). Its start command (`bun run start:deploy`) creates missing tables without data loss, imports the bundle when the database is empty, then serves.

### Scripts

| Command | What it does |
|-|-|
| `bun run seed:curated` | Pick tokens from the pools megafilter with credit estimates and queue them |
| `bun run reconstruct <mint>` | Backfill, holder scan, snapshot and attestation for one token now |
| `bun run snapshot:daily` | Refresh snapshots for every curated token |
| `bun run report` | Build and attest this week's Walls Report |
| `bun run attest:pending` | Attest every snapshot and report that has no attestation yet |
| `bun run holders <mint>` | Holder scan only |
| `bun run sas:keygen`, `bun run sas:setup` | Attester keypair, then the SAS credential and schema |
| `bun run bundle:export`, `bun run bundle:import` | Move computed results between databases |
| `bun test` | Unit tests (24) |
| `bun run smoke [baseUrl]` | End-to-end checks against a running server |

## How the CoinGecko API is used

| Feature | Endpoint | Code |
|-|-|-|
| Every trade since launch, adaptive slices | `/onchain/networks/solana/tokens/{mint}/trades/range` | [`onchain.ts:37`](src/lib/coingecko/onchain.ts#L37), [`trades.ts:100`](src/lib/walls/trades.ts#L100) |
| Pools, launchpad, first pool date | `/onchain/networks/solana/tokens/{mint}/pools` | [`onchain.ts:99`](src/lib/coingecko/onchain.ts#L99) |
| Metadata, logo, developer wallet, holder count, NSFW flag | `/onchain/networks/solana/tokens/{mint}/info` | [`onchain.ts:77`](src/lib/coingecko/onchain.ts#L77) |
| Quick view for any mint | `/tokens/{mint}/top_holders?include_pnl_details=true`, `/tokens/{mint}/top_traders` | [`sampled.ts:23`](src/lib/walls/sampled.ts#L23) |
| Validation gate | `/tokens/{mint}/top_traders` | [`report.ts:55`](src/lib/walls/report.ts#L55) |
| Basis of transferred tokens | `/onchain/networks/solana/wallets/{wallet}/transfers` | [`transferBasis.ts:72`](src/lib/walls/transferBasis.ts#L72) |
| A wallet's own break-even | `/onchain/wallets/{wallet}/pnl`, `/onchain/networks/solana/wallets/{wallet}/trades` | [`walletTrades.ts:36`](src/lib/walls/walletTrades.ts#L36) |
| Prices for snapshots and alerts | `/onchain/simple/networks/solana/token_price/{mints}` | [`onchain.ts:204`](src/lib/coingecko/onchain.ts#L204) |
| Candles and holder trend | `/tokens/{mint}/ohlcv/{tf}`, `/pools/{pool}/ohlcv/{tf}`, `/tokens/{mint}/holders_chart` | [`onchain.ts:154-189`](src/lib/coingecko/onchain.ts#L154-L189) |
| Curated set discovery | `/onchain/pools/megafilter` | [`seed-curated.ts`](scripts/seed-curated.ts) |
| Graduation feed | WebSocket `OnchainNewToken` | [`launchFeedWorker.ts:135`](src/workers/launchFeedWorker.ts#L135) |
| Live break-even tape | WebSocket `OnchainTrade` | [`liveTapeWorker.ts:102`](src/workers/liveTapeWorker.ts#L102) |
| Credit guard | `/key` | [`client.ts:178`](src/lib/coingecko/client.ts#L178) |

**Access tiers.** [`routeFor`](src/lib/coingecko/client.ts#L96) sends each call to the pro API, the Demo API, or GeckoTerminal's public API (same path minus `/onchain`) depending on the key. Only [`PUBLIC_PATHS`](src/lib/coingecko/client.ts#L86) are allowed without a paid plan; anything else returns 503 before any request is made.

**Visitor lane.** Requests triggered by visitors run inside [`runInUserLane`](src/lib/coingecko/client.ts#L49): a daily budget, fail-fast `BUSY` instead of queueing, and a credit floor on paid keys. Workers keep their own share of the rate limit.

Attribution: on-chain data provided by GeckoTerminal, powered by CoinGecko API.

## How Solana is used

- **Real balances from chain.** `getProgramAccounts` on the Token and Token-2022 programs, filtered by mint and sliced to owner and amount. Balances are summed by owner and checked against mint supply. Owners are classified: pool vaults, pump.fun bonding curves, Raydium, Meteora and Orca authorities, the burn address, the dev wallet and other program-owned accounts. Pools, curves and burns come out of the float.
- **Attestations.** Each full snapshot and each weekly report is written to the Solana Attestation Service (program `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`, devnet by default) under credential `BreakEvenWalls` (`6KPWMt2rsXYJ4NEsZkKRc1fySrRM42Zmeg3jXqUq2K4R`), schema `walls-snapshot` v1 (`86SiopuxKBMis3a5bDxBzVeU6nvnEAXyMyTDEP5CXrw`): `subject, kind, method, day, coverage_bps, sha256`. The attestation address is derived from the payload hash. `GET /snapshot/:id/verify` recomputes the hash and reads it back from chain ([`readAttestation`](src/lib/solana/attest.ts#L219)).
- **Blink: "Show my break-even".** A [Solana Action](https://solana.com/docs/advanced/actions) at `/api/actions/walls/:mint`. It is gasless: the wallet signs a plain message (the spec's `message` action, 10-minute expiry, HMAC-bound `state`), the server verifies the Ed25519 signature with `@solana/kit` ([`actionRoutes.ts:91`](src/routes/actionRoutes.ts#L91)), and the completed action shows a card with that wallet's break-even on the walls. `actions.json` is served at the root, and `Access-Control-Allow-Origin: *` is set only on Action routes.

## API

Full OpenAPI spec at `/docs`. Responses use `{ success, error, data }`.

| Route | Returns |
|-|-|
| `GET /token` | Curated leaderboard: nearest wall, coverage, strength |
| `GET /token/:mint` | Metadata, pools, recent snapshots |
| `GET /token/:mint/walls?mode=auto|full|sampled` | Distribution, walls, supply to clear, strength, validation, reconciliation, sources |
| `GET /token/:mint/estimate`, `POST /token/:mint/reconstruct` | Credit estimate; queue a full reconstruction (capped) |
| `GET /token/:mint/ohlcv?tf=day|hour`, `/holders-chart` | Chart data |
| `GET /wallet/:address/basis/:mint` | Your basis and the share of supply deeper underwater |
| `GET /snapshot/:id`, `/snapshot/:id/verify` | Payload, hash check, on-chain attestation |
| `GET /reports`, `/reports/latest`, `/reports/:week`, `/reports/study` | Weekly reports; live pooled study |
| `GET /og/token/:mint.png` | Share card |
| `GET /launches/recent`, `/launches/stats` | pump.fun graduation feed |
| `GET /og/token/:mint/you/:address.png` | Share card with a wallet's own break-even line |
| `GET /api/actions/walls/:mint`, `POST .../sign`, `.../verify`, `.../open`, `GET /actions.json` | Solana Action (blink) |
| `GET /live`, `/live/:mint`, `/live/:mint/stream` | Live tape: every trade classified against the seller's reconstructed basis (SSE stream) |
| `GET /health` | DB, mode, credits left, queue |

