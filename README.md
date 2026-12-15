<div align="center">

<img src="web/public/favicon.svg" alt="Break-Even Walls" width="120" height="120" />

# Break-Even Walls

**Where Solana holders are waiting to get their money back, and proof that they sell when they get there.**

Every memecoin has supply that was bought above today's price. When price climbs back to what those holders paid, many of them sell to get out flat. Break-Even Walls replays every trade of a Solana token from CoinGecko's on-chain API to find each wallet's real cost, reads current balances from Solana, shows where underwater supply piles up (the walls), and measures how hard holders actually sell when price returns to their break-even. Every snapshot is hashed and attested on Solana, so anyone can check the numbers were not changed later.

![CoinGecko](https://img.shields.io/badge/data-CoinGecko%20onchain%20API%20%2B%20WebSocket-111111)
![Solana](https://img.shields.io/badge/Solana-mainnet%20reads%20%2B%20SAS%20on%20devnet-111111)
![Blinks](https://img.shields.io/badge/Solana%20Actions-spec%20v2.4-111111)
![Study](https://img.shields.io/badge/study-35%20tokens%2C%20557k%20wallets-111111)
![Tests](https://img.shields.io/badge/tests-24%20passing-111111)
![Track](https://img.shields.io/badge/track-Analytics%2C%20Data%20%26%20Media-111111)

**Live demo:** [breakeven-walls.netlify.app](https://breakeven-walls.netlify.app) · **API:** [breakeven-walls-api.netlify.app](https://breakeven-walls-api.netlify.app/health) · **Video:** [youtu.be/_Djbc9lnAsI](https://youtu.be/_Djbc9lnAsI) · **Alerts:** [t.me/breakevenwall](https://t.me/breakevenwall) · [Backend README](backend/README.md) · [Web README](web/README.md) · [API reference](#the-api)

</div>

| Home | Token page |
|-|-|
| ![Home](docs/screenshots/home.jpg) | ![Token walls](docs/screenshots/token.jpg) |
| **Expected selling and real case files** | **Verify in your browser** |
| ![Case files](docs/screenshots/cases.jpg) | ![Verify](docs/screenshots/verify.jpg) |

## Demo video

[**Watch the 2:52 demo on YouTube**](https://youtu.be/_Djbc9lnAsI). Everything in it is a screen recording of the live site, voiced over, with nothing mocked up.

| Time | What you see |
|-|-|
| 0:00 | Logo intro |
| 0:06 | The hook: 46,500 $DCTY holders at a loss, then $588K sold in 4 hours when price came back |
| 0:25 | The leaderboard: every token ranked by the dollars waiting at its next wall |
| 0:49 | A token page: walls, share card, embed, case files, data quality, wallet check |
| 1:37 | The study: true break-even against fake levels, and what does not work |
| 2:00 | Proof: SAS attestation, hash recomputed in the browser, the Solana transaction |
| 2:15 | Any Solana token, live from CoinGecko |
| 2:21 | Share cards, embeds, Telegram alerts and the free JSON API |
| 2:46 | Close |

## The problem

A Solana memecoin chart tells you where price has been. It does not tell you who is stuck, at what price, or what they will do when price comes back. Traders guess at "resistance" from lines on a chart, and the data that would answer the question (every wallet's cost) is spread across hundreds of thousands of trades.

| What we found | Source | Date |
|-|-|-|
| Retail investors sell winners far more readily than losers and hold losers hoping to get back to even (the disposition effect) | Terrance Odean, ["Are Investors Reluctant to Realize Their Losses?"](https://doi.org/10.1111/0022-1082.00072), Journal of Finance 53(5) | 1998 |
| CoinGecko's on-chain API covers 51M+ tokens across 360+ networks, with DEX trades, holders and wallet PnL, but no field says where holders break even or whether they sell there | [Long Tail hackathon page](https://earn.superteam.fun), CoinGecko API docs | fetched 2026-12-14 |
| `top_holders` with PnL details gives an average buy price for the top 40 holders only, and that average ignores sells | [CoinGecko top holders endpoint](https://docs.coingecko.com/reference/top-token-holders-token-address) and our checks (`backend/README.md`, Accuracy notes) | 2026-12-08 |
| Across 35 Solana tokens we rebuilt from every trade, holders sell **4.6%** of their tokens within 4 hours when price reaches their cost, against **2.2%** when it sits just below (2.08x, 95% CI 1.77 to 2.46) | `GET /reports/study`, field `supplySold` | 2026-12-13 |
| The same study shows walls **do not** stop price: price was turned back at 50.6% of walls and 52.4% of quiet levels (0.95x, CI 0.87 to 1.04) | `GET /reports/study`, field `wallTest` | 2026-12-13 |

So a wall is not a ceiling. It is a pile of supply that is likely to be sold into any rally that reaches it. That is the insight, and it is measurable per token in dollars.

## The solution

1. **Rebuild.** For each token, Break-Even Walls pulls every trade since launch from CoinGecko's `trades/range` endpoint, nets them per transaction so routed swaps do not double count, and computes each wallet's moving average cost.
2. **Reconcile.** Current balances come from Solana itself (every token account of the mint), summed by owner and checked against supply. Pools, bonding curves and burn addresses are removed from the float. Tokens that arrived by transfer inherit the sender's cost.
3. **Validate.** Our per-wallet totals must match CoinGecko `top_traders` (80% of 20 or more traders within 2%) before a token joins the study. Tokens that fail are listed with the reason.
4. **Find the walls.** Underwater supply is binned on a log scale above the current price. A wall is a local peak holding at least 0.5% of float.
5. **Measure.** For every wallet and 4-hour period, did price reach its break-even, and did it sell? Pooled across tokens with confidence intervals from resampling whole tokens, against fake levels 20% below and 25% above cost.
6. **Price it.** Each wall becomes "about $X likely to sell within 4 hours if price gets there", with a range, from that token's own measured sell share.
7. **Replay.** A no-look-ahead backtest walks history day by day and saves the biggest real moments when price hit a wall (case files).
8. **Prove.** Each snapshot is canonical JSON hashed with SHA-256, and the hash is written to the Solana Attestation Service. The browser can recompute the hash and compare it with the chain.

In plain terms:

- **Before you buy a rally**, you can see how many dollars of holder supply are waiting to sell into it, and where.
- **If you are a holder**, you can paste your wallet (or sign a free message in a Blink) and see where you stand against everyone else.
- **If you write about Solana**, you can embed a live wall chart that stays current after you publish.
- **Every number can be checked.** Each value on a token page names the CoinGecko endpoint it came from, and each snapshot hash is on Solana.

## What each user gets

| User | Does | Gets |
|-|-|-|
| Trader | Opens a token page | The walls above price, the dollars likely to sell at each one, distance from price, and real past cases when price hit a wall |
| Holder | Pastes a wallet or signs a Blink message | Their own break-even placed on the walls, how much supply is deeper underwater, and a personal share card |
| Writer or analyst | Embeds `/embed/{mint}` or reads `/study` | A live chart that keeps updating, and a study with method, per-token CIs and exclusions |
| Builder | Calls the JSON API | Walls, sell pressure, case files, study and verification, no key needed (full reference at `/docs`) |
| Channel follower | Joins [t.me/breakevenwall](https://t.me/breakevenwall) | An alert with a share card when price approaches a large wall |

## Try it in two minutes

No wallet, no keys. You need `curl` and `jq`. The outputs below were captured on 2026-12-14 against a local backend in keyless mode; the live API at `https://breakeven-walls-api.netlify.app` answers the same way.

```bash
API=https://breakeven-walls-api.netlify.app

# 1. Is it up, and on which CoinGecko access tier?
curl -s $API/health | jq -c '.data | {db, mode, apiTier}'
```
```
{"db":true,"mode":"read-only (recorded data)","apiTier":"keyless"}
```

```bash
# 2. The headline finding, pooled across tokens
curl -s $API/reports/study | jq -c '.data.supplySold | {touch, under, ratio, ci, tokens}'
```
```
{"touch":0.0458,"under":0.0221,"ratio":2.075,"ci":[1.772,2.459],"tokens":35}
```
(Rounded here for reading.) Holders sell 4.6% of their supply within 4 hours when price reaches their cost, against 2.2% just below.

```bash
# 3. Dollars likely to sell at the two walls nearest price, for $DCTY
curl -s $API/token/9hjBLBrc7WZW2H8UQvBAvG5WiTZotXUv2Bdcn4f4pump/walls | jq -c '.data.sellPressure.walls[:2][] | {lo, hi, usd}'
```
```
{"lo":0.000892389765991,"hi":0.00137662432479,"usd":4558.23286116}
{"lo":0.000433297800288,"hi":0.000621828370697,"usd":2044.13994962}
```

```bash
# 4. Re-hash a stored snapshot and read its attestation back from Solana
curl -s $API/snapshot/cmxl50pzj03fdzsw8btdndmne/verify | jq -c '.data | {payloadMatches, onchainMatches, cluster, attestation}'
```
```
{"payloadMatches":true,"onchainMatches":true,"cluster":"devnet","attestation":"J5bcwhmP1PAprUjW3SkTZcYuJpYzc1asxHHuSEGR5nio"}
```

```bash
# 5. Same check with no Break-Even Walls server at all: the hash is inside the attestation account
curl -s https://api.devnet.solana.com -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["J5bcwhmP1PAprUjW3SkTZcYuJpYzc1asxHHuSEGR5nio",{"encoding":"base64"}]}' \
  | jq -r '.result.value.data[0]' | base64 -d | xxd -p | tr -d '\n' | grep -o 6dc223634470aa034b728ab69279bf9199f244da8012afd937fde8208f724f2c
```
```
6dc223634470aa034b728ab69279bf9199f244da8012afd937fde8208f724f2c
```
The account is owned by the SAS program `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`, and the hash matches `storedSha256` from command 4.

```bash
# 6. The Solana Action (Blink) a wallet can open
curl -s $API/api/actions/walls/9hjBLBrc7WZW2H8UQvBAvG5WiTZotXUv2Bdcn4f4pump | jq -c '{title, label, actions: (.links.actions | length)}'
```
```
{"title":"$DCTY break-even walls","label":"Show my break-even","actions":2}
```

## The full flow step by step with a real example

The example is $DCTY (`9hjBLBrc7WZW2H8UQvBAvG5WiTZotXUv2Bdcn4f4pump`), the featured case on the home page. Its numbers come from the backtest, which only uses trades from before each moment.

```mermaid
sequenceDiagram
  autonumber
  participant U as Visitor or wallet
  participant W as Web (TanStack Start)
  participant B as Backend (Fastify)
  participant CG as CoinGecko API
  participant RPC as Solana mainnet RPC
  participant SAS as Solana Attestation Service (devnet)
  B->>CG: trades/range in 30-day windows, every trade since launch
  B->>CG: pools, token info, top_traders (validation)
  B->>RPC: every token account of the mint (balances)
  B->>B: net fills, wallet cost, transfer basis, walls, sell share, backtest
  B->>SAS: attest SHA-256 of the canonical snapshot
  U->>W: open /token/{mint}
  W->>B: walls, OHLCV, holders, case files
  B->>CG: token OHLCV and pools (live, via GeckoTerminal when keyless)
  W->>U: verdict, walls with dollars likely sold, case files
  U->>B: Blink: sign a free message
  B->>B: verify Ed25519 signature, place wallet on the walls
  U->>B: GET /snapshot/{id}/verify
  B->>SAS: read attestation, compare hash
```

1. **Every trade.** The backfill pulled $DCTY's full history through `GET /onchain/networks/solana/tokens/{mint}/trades/range`, split adaptively so busy windows never time out.
   > Code: [`backfillToken`](backend/src/lib/walls/trades.ts#L235), [`netFills`](backend/src/lib/walls/trades.ts#L50)
2. **Wallet costs and balances.** Positions were rebuilt per wallet and matched to on-chain balances. Tokens received by transfer got the sender's cost.
   > Code: [`computePositions`](backend/src/lib/walls/positions.ts#L58), [`scanHolders`](backend/src/lib/solana/holders.ts#L66), [`assignTransferBasis`](backend/src/lib/walls/transferBasis.ts#L72)
3. **The wall forms.** On Nov 20, 2026, after a run from $0.0000258 to $0.0188 and back down, a wall from $0.00455 to $0.0196 held **58.6% of float**, with **46.5K holders** waiting to get back to even.
4. **Price arrives.** When price climbed into the wall, **1.1K holders sold $588K** within 4 hours, **7.9x** the usual pace for that token. Price was turned back, and 24 hours later sat 40.8% below the wall.
   > Code: [`backtestWalls`](backend/src/lib/walls/backtest.ts#L74), [`finishCases`](backend/src/lib/walls/backtest.ts#L166). Live: `GET /reports/study`, field `featuredCase`
5. **Today's walls in dollars.** The token page turns $DCTY's own measured sell share into "about $4.6K likely to sell" at the nearest wall above price, with a range.
   > Code: [`sellPressure`](backend/src/lib/walls/snapshot.ts#L174), [`supplyShare`](backend/src/lib/walls/strength.ts#L283)
6. **Hash and attest.** The snapshot's canonical JSON was hashed and attested on devnet. The attestation account is derived from the hash, so anyone can find it.
   > Code: [`attestSnapshot`](backend/src/lib/walls/snapshot.ts#L231), [`publishAttestation`](backend/src/lib/solana/attest.ts#L168). Real: attestation [`J5bcwh…5nio`](https://explorer.solana.com/address/J5bcwhmP1PAprUjW3SkTZcYuJpYzc1asxHHuSEGR5nio?cluster=devnet) for snapshot `cmxl50pzj03fdzsw8btdndmne`, tx [`5WVQNj…dsB1`](https://explorer.solana.com/tx/5WVQNjUTJ6R2ud7SxCFKPzaECpy8r12KPfkYx4TnLkPZA3bHEgSKagepWcXNM2J6frBg3SwrfhJ1jUFPN8QydsB1?cluster=devnet)
7. **A holder checks in.** In the Blink, a wallet signs a plain message (no transaction, no fee). The server verifies the Ed25519 signature and returns that wallet's break-even on the walls with a personal card.
   > Code: [`actionRoutes`](backend/src/routes/actionRoutes.ts#L104), signature check at [`actionRoutes.ts:91`](backend/src/routes/actionRoutes.ts#L91)
8. **Anyone verifies.** `/snapshot/{id}/verify` recomputes the hash and reads it back from chain; the docs page does the same hash in the browser with Web Crypto.
   > Code: [`snapshotRoutes.ts:20`](backend/src/routes/snapshotRoutes.ts#L20), [`readAttestation`](backend/src/lib/solana/attest.ts#L219), [`web/src/lib/canonical.ts:15`](web/src/lib/canonical.ts#L15)

## Live deployment

| What | Where |
|-|-|
| Demo video | [youtu.be/_Djbc9lnAsI](https://youtu.be/_Djbc9lnAsI) (2:52) |
| Web | [breakeven-walls.netlify.app](https://breakeven-walls.netlify.app) (Netlify, SSR function) |
| API | [breakeven-walls-api.netlify.app](https://breakeven-walls-api.netlify.app/health) (Netlify Function, Aiven Postgres, keyless read-only mode) |
| SAS program | [`22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`](https://explorer.solana.com/address/22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG?cluster=devnet) |
| SAS credential `BreakEvenWalls` (devnet) | [`6KPWMt2rsXYJ4NEsZkKRc1fySrRM42Zmeg3jXqUq2K4R`](https://explorer.solana.com/address/6KPWMt2rsXYJ4NEsZkKRc1fySrRM42Zmeg3jXqUq2K4R?cluster=devnet) |
| SAS schema `walls-snapshot` v1 (devnet) | [`86SiopuxKBMis3a5bDxBzVeU6nvnEAXyMyTDEP5CXrw`](https://explorer.solana.com/address/86SiopuxKBMis3a5bDxBzVeU6nvnEAXyMyTDEP5CXrw?cluster=devnet) |
| Example attestation | [`J5bcwhmP1PAprUjW3SkTZcYuJpYzc1asxHHuSEGR5nio`](https://explorer.solana.com/address/J5bcwhmP1PAprUjW3SkTZcYuJpYzc1asxHHuSEGR5nio?cluster=devnet) |
| Solana Action | `GET {API}/api/actions/walls/{mint}`, mapped from `{WEB}/token/{mint}` by `{WEB}/actions.json` |
| Telegram alerts | [t.me/breakevenwall](https://t.me/breakevenwall), bot [@BreakEvenWallBot](https://t.me/BreakEvenWallBot) |

## Live evidence

| Claim | Evidence |
|-|-|
| Snapshots are attested on Solana and match their stored payload | Command 4 and 5 in [Try it](#try-it-in-two-minutes); every snapshot in `GET /reports/study` field `snapshots` lists its `sha256` and `attestation` |
| 37 tokens on the leaderboard, rebuilt from every trade (FIONA alone has 444,849 trades) | `GET /token`, fields `tradeCount`, `historyComplete`, `coverage` |
| 35 tokens pass validation and full history; 2 are excluded with a reason | `GET /reports/study`, fields `tokens`, `excluded` |
| 557,762 wallet positions and 12.97M wallet-periods where price reached a break-even | `GET /reports/study`, fields `wallets`, `touches` |
| The effect is specific to the break-even, not just "closer to even sells more": the real level beats a fake level 20% below by 1.27x (CI 1.20 to 1.36), 27 of 35 tokens agree | `GET /reports/study`, field `excessOverPlacebo` |
| Walls are not a price ceiling (we publish this) | `GET /reports/study`, field `wallTest`: 318 of 629 wall touches rejected vs 412 of 787 quiet levels |
| Live price charts work with no CoinGecko key | `GET /token/{mint}/ohlcv?tf=day` returns candles plus `source`: the CoinGecko path that produced them and its SHA-256 |
| A real alert was delivered to Telegram with a share card | [t.me/breakevenwall](https://t.me/breakevenwall) |

## The stack

| Layer | What | Version |
|-|-|-|
| Runtime | Bun | 1.4.4 |
| API | Fastify, CORS, rate limit, Swagger | fastify 5.6.2, rate-limit 10.3.0 |
| Data | Postgres 16 via Prisma (pg adapter) | prisma 7.2.0 |
| Market data | CoinGecko REST (pro, demo or keyless via GeckoTerminal) and WebSocket | API v3, onchain |
| Solana | `@solana/kit` (RPC, Ed25519 verify), `@solana/attestation` (SAS) | 8.6.0, 2.1.0 |
| Share cards | satori and resvg (wasm) | 0.64.3, 2.6.2 |
| Web | TanStack Start, Router, Query, React, Tailwind, HeroUI, GSAP, Lenis | start 1.149.0, react 19.2.3, tailwind 4.1.18 |
| Build | Vite with the Nitro plugin | vite 7.3.1 |
| Alerts | Telegram Bot API | |

## How the CoinGecko API is used

CoinGecko data is the input to every number on the site. Each response that feeds a snapshot is hashed and listed in the snapshot's `sources`, and the token page shows which endpoint produced which number. Walls, scores and labels are computed by Break-Even Walls, and the UI says so next to the attribution.

| Endpoint | What we use it for | Code |
|-|-|-|
| `GET /onchain/networks/solana/tokens/{mint}/trades/range` | Every trade since launch, in 30-day windows with cursors, split adaptively. The basis of each wallet's cost | [`onchain.ts:37`](backend/src/lib/coingecko/onchain.ts#L37), [`trades.ts:100`](backend/src/lib/walls/trades.ts#L100) |
| `GET /onchain/networks/solana/tokens/{mint}/top_traders` | Validation gate: our net position for the top traders must match (80% within 2%) | [`onchain.ts:147`](backend/src/lib/coingecko/onchain.ts#L147), [`report.ts:55`](backend/src/lib/walls/report.ts#L55) |
| `GET /onchain/networks/solana/tokens/{mint}/top_holders?include_pnl_details=true` | Quick view for any mint in seconds, before a full rebuild | [`onchain.ts:121`](backend/src/lib/coingecko/onchain.ts#L121), [`sampled.ts:23`](backend/src/lib/walls/sampled.ts#L23) |
| `GET /onchain/networks/solana/wallets/{w}/transfers` | Tokens that moved between wallets inherit the sender's cost | [`transferBasis.ts:72`](backend/src/lib/walls/transferBasis.ts#L72) |
| `GET /onchain/networks/solana/wallets/{w}/trades`, `GET /onchain/wallets/{w}/pnl` | Personal break-even for a wallet on a token we have not rebuilt | [`onchain.ts:239`](backend/src/lib/coingecko/onchain.ts#L239), [`walletTrades.ts:36`](backend/src/lib/walls/walletTrades.ts#L36) |
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Pools, liquidity, launchpad, first pool date, wallets trading in 24h | [`onchain.ts:99`](backend/src/lib/coingecko/onchain.ts#L99) |
| `GET /onchain/networks/solana/tokens/{mint}/ohlcv/{tf}` and `/pools/{pool}/ohlcv/{tf}` | Price chart (follows pool migrations); completeness check of our volume against candles | [`onchain.ts:164-189`](backend/src/lib/coingecko/onchain.ts#L164-L189), [`tokenRoutes.ts:202`](backend/src/routes/tokenRoutes.ts#L202) |
| `GET /onchain/simple/networks/solana/token_price/{mints}` | Price for each snapshot and for alerts (up to 100 mints per call) | [`onchain.ts:204`](backend/src/lib/coingecko/onchain.ts#L204) |
| `GET /onchain/networks/solana/tokens/{mint}/info`, `/holders_chart` | Metadata, logo, developer wallet, holder count and holder history | [`onchain.ts:77`](backend/src/lib/coingecko/onchain.ts#L77), [`onchain.ts:154`](backend/src/lib/coingecko/onchain.ts#L154) |
| `GET /onchain/pools/megafilter` | Picking the curated token set by age, liquidity, activity and GT score | `backend/scripts/seed-curated.ts` |
| WebSocket `OnchainNewToken` | The graduates page: launchpad graduations as they happen, one click from a full rebuild | [`launchFeedWorker.ts:135`](backend/src/workers/launchFeedWorker.ts#L135), [`ws.ts:27`](backend/src/lib/coingecko/ws.ts#L27) |
| WebSocket `OnchainTrade` | Live tape: each sell tagged against the seller's own cost (at even, at a loss, in profit) | [`liveTapeWorker.ts:102`](backend/src/workers/liveTapeWorker.ts#L102), [`liveTape.ts:56`](backend/src/lib/walls/liveTape.ts#L56) |
| `GET /key` | Credit guard: backfills pause before the key runs low | [`client.ts:178`](backend/src/lib/coingecko/client.ts#L178) |

**Three access tiers.** One client routes every call by tier, so the site keeps working when a key is missing or runs out. `/health` reports the tier as `apiTier`.

| Tier | Set | Base URL | What works |
|-|-|-|-|
| Paid (Analyst+) | `COINGECKO_API_KEY` | `pro-api.coingecko.com/api/v3` | Everything: backfills, daily refresh, quick views, rebuilds for any token, both WebSocket streams |
| Demo | `COINGECKO_API_KEY`, `COINGECKO_PLAN=demo` | `api.coingecko.com/api/v3` | Recorded walls and study, plus live charts, pools, info and prices |
| Keyless | nothing | `api.geckoterminal.com/api/v2` (same path minus `/onchain`) | Same as Demo, through the public API CoinGecko documents for keyless use |

Paid-only paths return a clear 503 instead of failing upstream. Code: [`PUBLIC_PATHS`](backend/src/lib/coingecko/client.ts#L86), [`routeFor`](backend/src/lib/coingecko/client.ts#L96).

**Credit safety.** Anyone can open any token, so visitor-triggered calls run in their own lane with a daily budget (`USER_DAILY_CALLS`) and fail fast with a 503 instead of queueing behind the workers ([`runInUserLane`](backend/src/lib/coingecko/client.ts#L49)). On-demand rebuilds carry a hard call budget (`RECONSTRUCT_MAX_CREDITS`).

**Attribution.** "On-chain data provided by GeckoTerminal" and "Powered by CoinGecko API" appear next to the data on every page and embed, following the attribution guide ([`Attribution.tsx`](web/src/components/Attribution.tsx)).

## How Solana is used

- **On-chain balances (mainnet).** Holders are read from every token account of the mint with `getProgramAccounts` on the Token and Token-2022 programs, sliced to owner and amount, summed by owner and reconciled to supply. Owners are classified, and pool vaults, pump.fun bonding curves, AMM authorities and the burn address are removed from the float. Code: [`scanHolders`](backend/src/lib/solana/holders.ts#L66), [`classifyOwners`](backend/src/lib/solana/exclusions.ts#L55).
- **Solana Attestation Service (devnet).** Each full snapshot and weekly report is attested under credential `BreakEvenWalls`, schema `walls-snapshot` v1 (`subject, kind, method, day, coverage_bps, sha256`). The attestation address is derived from the hash. Code: [`attest.ts`](backend/src/lib/solana/attest.ts).
- **Solana Actions and Blinks (spec v2.4).** `/api/actions/walls/{mint}` uses the `message` action: the wallet signs a plain message with a 10-minute expiry and HMAC-bound state, the server verifies the Ed25519 signature with `@solana/kit`, and the completed action shows that wallet's own break-even. `actions.json` maps token pages to the Action. Code: [`actionRoutes.ts`](backend/src/routes/actionRoutes.ts).
- **Wallet check on the site.** Paste any Solana address, or use "Try a real holder", to see that wallet's cost placed on the walls. Code: [`WalletCheck`](web/src/routes/token/$mint.tsx#L411).

## Repo layout

| Folder | What | README |
|-|-|-|
| `backend/` | Fastify API, workers, CoinGecko client, wall engine, study, backtest, SAS attestations, Solana Actions, share cards, alerts | [backend/README.md](backend/README.md) |
| `web/` | TanStack Start site: home, token pages, graduates, study, API docs, embeds | [web/README.md](web/README.md) |
| `backend/data/bundle.json` | Recorded, hash-checked results (41 tokens, 79 snapshots, the weekly report) so the site runs with no key | |
| `docs/screenshots/` | README screenshots | |
| `docker-compose.yml` | Local Postgres 16 | |

## Run locally

Needs [Bun](https://bun.sh) 1.2+ and Docker for Postgres. No CoinGecko key is required.

```bash
docker compose up -d                 # Postgres on :5432

# backend on :3700
cd backend
bun install
cp .env.example .env                 # set JWT_SECRET to 32+ characters: openssl rand -hex 32
bun run db:push                      # create tables on a fresh database
bun run bundle:import                # load the recorded, hash-checked results
bun run dev

# web on :3200
cd ../web
bun install
cp .env.example .env                 # VITE_API_URL=http://localhost:3700
bun run dev
```

Add `COINGECKO_API_KEY` to `backend/.env` for live backfills and streams, and `ATTESTER_SECRET_KEY` (a funded devnet keypair, `bun run sas:keygen`) to attest new snapshots. `bun test` runs the unit tests, and `bun run smoke` checks every surface of a running server end to end.

## Deploy

**Backend on Netlify** (how the live demo runs): `backend/netlify.toml` serves the whole API from one function ([`netlify/functions/api.mts`](backend/netlify/functions/api.mts)) and runs Telegram alerts as a scheduled function every 30 minutes ([`alerts.mts`](backend/netlify/functions/alerts.mts)). Load the database once with `bun scripts/import-bundle.ts`, set `DATABASE_POOL_MAX=2` for small connection limits, and `DATABASE_CA_CERT` when the host signs with its own CA (Aiven does).

**Backend on any Docker host with Postgres**: build `backend/Dockerfile`. On start it creates missing tables (`prisma db push`, never with data loss), imports the bundle when the database is empty, then serves. Set `DATABASE_URL`, `JWT_SECRET`, `PUBLIC_API_URL`, `PUBLIC_WEB_URL`, `CORS_ORIGINS`, `TRUST_PROXY_HOPS=1` and `SSR_SHARED_SECRET`. A CoinGecko key is optional. For live alerts in the channel, also set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`: alerts price walls live from CoinGecko, so they run without a key too, and each one dates the walls it uses.

**Web**: root `web/`, build `bun run build`, with `VITE_API_URL` and the same `SSR_SHARED_SECRET`. On Netlify, `web/netlify.toml` sets `NITRO_PRESET=netlify`; Vercel needs no extra config.

## If something is down

| Symptom | What to do |
|-|-|
| The API does not answer | Attestations are still on Solana: use command 5 in [Try it](#try-it-in-two-minutes) to check any snapshot hash straight from devnet |
| `/health` says `apiTier: keyless` | Expected without a key. Recorded walls, study and proofs are served from the bundle; charts, pools and prices stay live through GeckoTerminal |
| A route returns 503 `needs a paid CoinGecko plan` | That endpoint (trades, holders, wallet PnL, megafilter, WebSocket) is paid-only. Set `COINGECKO_API_KEY` |
| 503 `BUSY` | The visitor lane's daily CoinGecko budget is spent or the rate limiter is full. Try again later; workers are unaffected |
| 429 `RATE_LIMITED` | Per-visitor rate limit. Wait a minute |
| A token page has no walls | Only rebuilt tokens have walls. Large tokens like BONK show a panel explaining the tool is built for the long tail |

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    WB[Web: token pages, study, graduates, docs]
    EM[Embeds in articles]
    BL[Blink clients and wallets]
    TG[Telegram channel]
  end
  subgraph Backend
    API[Fastify routes]
    CL[CoinGecko client: tier routing, lanes, budgets]
    WE[Wall engine: fills, positions, balances, walls]
    ST[Study and backtest]
    AT[Attestor]
    WK[Workers: backfill, snapshot, report, alerts, launch feed, live tape]
    OG[Share cards]
    DB[(Postgres)]
  end
  subgraph CoinGecko
    REST[On-chain REST API or GeckoTerminal]
    WS[WebSocket: OnchainTrade, OnchainNewToken]
  end
  subgraph Solana
    RPC[Mainnet RPC: token accounts]
    SAS[Attestation Service on devnet]
  end
  WB ==> API
  EM ==> API
  BL ==> API
  API ==> CL
  WK ==> CL
  CL ==> REST
  WK ==> WS
  WK ==> WE
  WE ==> RPC
  WE ==> ST
  WE ==> DB
  ST ==> DB
  WK ==> AT
  AT ==> SAS
  API ==> SAS
  API ==> OG
  WK ==> TG
```

## The API

Free JSON API, `{ success, error, data }`, no key. The full interactive reference with live examples is at `/docs` on the web app, and OpenAPI is served by the backend.

| Route | Returns |
|-|-|
| `GET /token` | Leaderboard: nearest wall, likely dollars sold, coverage, strength |
| `GET /token/{mint}` | Metadata, pools, recent snapshots, a sample holder |
| `GET /token/{mint}/walls` | Distribution, walls, sell pressure, case files, validation, reconciliation, sources |
| `GET /token/{mint}/ohlcv?tf=day\|hour` | Price candles |
| `GET /wallet/{address}/basis/{mint}` | A wallet's cost and the supply deeper underwater |
| `GET /snapshot/{id}`, `/snapshot/{id}/verify` | Payload, hash check, on-chain attestation |
| `GET /reports/study`, `/reports/latest` | Live pooled study, weekly report |
| `GET /launches/recent`, `/launches/stats` | Graduation feed |
| `GET /og/token/{mint}.png` | Share card |
| `GET /api/actions/walls/{mint}` | Solana Action |
| `GET /live/{mint}/stream` | Live tape (SSE) |

More in [backend/README.md](backend/README.md#api).

## Claims and how to check them

| # | Claim | Check | Result |
|-|-|-|-|
| 1 | Holders sell about twice as much supply at their break-even | `curl -s $API/reports/study \| jq .data.supplySold` | ratio 2.08, CI 1.77 to 2.46, 35 tokens |
| 2 | It is specific to the break-even level | `curl -s $API/reports/study \| jq .data.excessOverPlacebo` | 1.27x vs a fake level 20% below, CI 1.20 to 1.36, 27 of 35 tokens above 1 |
| 3 | Walls do not stop price | `curl -s $API/reports/study \| jq .data.wallTest` | 0.95x, CI 0.87 to 1.04. We say so on the study page |
| 4 | Snapshots were not changed after the fact | commands 4 and 5 in [Try it](#try-it-in-two-minutes) | Stored, recomputed and on-chain hashes all match |
| 5 | Our reconstruction matches CoinGecko | `curl -s $API/token/{mint}/walls \| jq .data.validation` | Share of top traders within 2%; tokens under 80% are excluded |
| 6 | No look-ahead in case files | [`backtest.ts:74`](backend/src/lib/walls/backtest.ts#L74) | Positions at each decision point are rebuilt from earlier trades only |
| 7 | The site runs without a key | `curl -s $API/health \| jq .data.apiTier` | `keyless`, with live charts from GeckoTerminal |
| 8 | Tests pass | `cd backend && bun test` | 24 pass, 0 fail |

## What it costs

| Item | Who pays | Measured |
|-|-|-|
| One attestation on devnet | Attester | 5,000 lamports fee plus 1,156,175 lamports rent for the 321-byte account (tx `5WVQNj…dsB1`) |
| Blink check | The holder | Nothing: a signed message, no transaction |
| Full rebuild of a non-curated token | Our CoinGecko key | Capped at `RECONSTRUCT_MAX_CREDITS` (3,000 calls by default); `GET /token/{mint}/estimate` gives the estimate first |
| Visitor requests per day | Our CoinGecko key | Capped at `USER_DAILY_CALLS` (6,000 by default) |
| WebSocket streams | Our CoinGecko key | 0.1 credit per message, live tape capped at `LIVE_TAPE_MAX_MSGS_PER_DAY` (20,000) |

## What is real vs recorded

| Real | Recorded or limited |
|-|-|
| Every trade, pool, price and holder count comes from CoinGecko's API | Without a key, walls and the study are served from the recorded bundle (snapshots as of 2026-12-13). The UI labels this |
| Balances come from Solana mainnet token accounts | Historical holdings in the backtest come from trades only; wallet-to-wallet transfers are not replayed there |
| Attestations are real devnet transactions you can read from chain | Attestations are on devnet, not mainnet |
| The study, placebo test and wall test are computed from 557,762 wallet positions | 35 tokens is a curated long-tail sample, not every Solana token |
| Live charts and prices are fetched live, even keyless | Paid-only features (rebuilds, live tape, graduates stream) need a paid key |

## Security

**Keys.** The CoinGecko key, attester keypair, Telegram token and secrets live only in gitignored `backend/.env`. The web app never sees the CoinGecko key; it talks to our backend only. `.env.example` files hold no real values.

**Threat model.**

| Threat | Control |
|-|-|
| A visitor drains the CoinGecko key | Visitor lane with a daily budget, fail-fast 503, per-rebuild call budget, credit floor on paid keys |
| Rate-limit evasion through spoofed headers | `X-Forwarded-For` is trusted only for `TRUST_PROXY_HOPS`; the web's server-side calls send the visitor IP only with a matching `SSR_SHARED_SECRET` (timing-safe compare); IPv6 bucketed by /64 ([`clientKey.ts`](backend/src/utils/clientKey.ts)) |
| Forged Blink identity | Ed25519 signature over a server-built message with expiry and HMAC-bound state |
| Spoofed token names (right-to-left override, zero-width tricks) | Bidi, zero-width and control characters stripped from upstream text |
| Tampered numbers | SHA-256 of canonical JSON attested on Solana; verify route and in-browser re-hash |
| Clickjacking | CSP `frame-ancestors 'none'` everywhere except `/embed/*`, which is meant to be framed |
| Upstream errors leaking internals | Errors map to codes (`BUSY`, `RATE_LIMITED`, `NOT_FOUND`); no stack traces to clients |
| Shocking images in the graduates feed | Tokens flagged `is_nsfw` by CoinGecko are hidden |

**Limits, stated plainly.**
- A wall shows where supply waits to break even, not a price prediction. The backtest shows walls do not stop price.
- Cost basis is rebuilt from DEX trades. Tokens bought off-DEX or through unusual routes get a transfer basis or stay unknown, and every snapshot reports that share.
- The attester for new snapshots must be funded on devnet; existing attestations stay valid regardless.

## Submission

CoinGecko API × Superteam, Long Tail hackathon, December 2026. Track: **Analytics, Data & Media**.

| Requirement | Where |
|-|-|
| Live app | [Live deployment](#live-deployment) |
| Public GitHub repo | This repository |
| Demo video (3 minutes max) | [youtu.be/_Djbc9lnAsI](https://youtu.be/_Djbc9lnAsI) (2:52) |
| Setup steps and `.env.example` | [Run locally](#run-locally), [`backend/.env.example`](backend/.env.example), [`web/.env.example`](web/.env.example) |
| How CoinGecko API is used | [How the CoinGecko API is used](#how-the-coingecko-api-is-used) |
| How Solana is used | [How Solana is used](#how-solana-is-used) |
| Two to four screenshots | Top of this README |
| CoinGecko attribution wherever data is shown | [`Attribution.tsx`](web/src/components/Attribution.tsx), on every page and embed |
| No committed keys | `.env` files are gitignored; keys load from the environment only |

**How it maps to the judging criteria.**
- **Usefulness:** traders, holders and writers get a number they cannot get elsewhere: dollars likely to sell at each level above price.
- **CoinGecko data at work:** every wall is rebuilt from `trades/range`, validated against `top_traders`, priced with `token_price`, and kept live with both WebSocket streams.
- **Execution:** runs end to end from this README with no key, and with full power with one.
- **Solana integration:** mainnet token-account balances, SAS attestations, and a Blink that signs a message.
- **The track's lens:** the insight is original (break-even selling measured in dollars per wall), checked (placebo levels, validation, no look-ahead), honest (walls do not stop price), and shareable (cards, embeds, Telegram, Blinks).

## Built during the hackathon

Everything here was built from Dec 1, 2026 for this hackathon: the data pipeline, wall engine, study, backtest, attestations, Actions, live tape, alerts and the whole site. The `backend/` and `web/` folders started from two generic in-house starter templates (a Fastify server skeleton and a TanStack Start shell). Neither is a CoinGecko Builder Kit recipe.

## Disclaimers

Research, not financial advice. Walls describe how holders have behaved, not where price will go. Attestations are on Solana devnet. CoinGecko and GeckoTerminal are trademarks of their owners; Break-Even Walls is not affiliated with them.

## License

MIT, see [LICENSE](LICENSE).

## AI use

Break-Even Walls calls no language model at runtime: every number is computed by code from CoinGecko and Solana data. We built it with Claude Code, with a person choosing the idea, approving the method, holding the keys and deciding what shipped.
