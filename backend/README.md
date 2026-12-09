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

