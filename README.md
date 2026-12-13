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

**Live demo:** not deployed yet (see [Live deployment](#live-deployment)) · **Video:** to be added · **Alerts:** [t.me/breakevenwall](https://t.me/breakevenwall) · [Backend README](backend/README.md) · [Web README](web/README.md) · [API reference](#the-api)

</div>

| Home | Token page |
|-|-|
| ![Home](docs/screenshots/home.jpg) | ![Token walls](docs/screenshots/token.jpg) |
| **Expected selling and real case files** | **Verify in your browser** |
| ![Case files](docs/screenshots/cases.jpg) | ![Verify](docs/screenshots/verify.jpg) |

## The problem

A Solana memecoin chart tells you where price has been. It does not tell you who is stuck, at what price, or what they will do when price comes back. Traders guess at "resistance" from lines on a chart, and the data that would answer the question (every wallet's cost) is spread across hundreds of thousands of trades.

| What we found | Source | Date |
|-|-|-|
| Retail investors sell winners far more readily than losers and hold losers hoping to get back to even (the disposition effect) | Terrance Odean, ["Are Investors Reluctant to Realize Their Losses?"](https://doi.org/10.1111/0022-1082.00072), Journal of Finance 53(5) | 1998 |
| CoinGecko's on-chain API covers 51M+ tokens across 360+ networks, with DEX trades, holders and wallet PnL, but no field says where holders break even or whether they sell there | [Long Tail hackathon page](https://earn.superteam.fun), CoinGecko API docs | fetched 2026-12-14 |
| `top_holders` with PnL details gives an average buy price for the top 40 holders only, and that average ignores sells | [CoinGecko top holders endpoint](https://docs.coingecko.com/reference/top-token-holders-token-address) and our checks (`backend/README.md`, Accuracy notes) | 2026-12-08 |
| Across 35 Solana tokens we rebuilt from every trade, holders sell **4.6%** of their tokens within 4 hours when price reaches their cost, against **2.2%** when it sits just below (2.08x, 95% CI 1.77 to 2.46) | `GET /reports/study`, field `supplySold` | 2026-12-13 |
| The same study shows walls **do not** stop price: price was turned back at 50.6% of walls and 52.4% of quiet levels (0.95x, CI 0.87 to 1.04) | `GET /reports/study`, field `wallTest` | 2026-12-13 |

