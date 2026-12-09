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

