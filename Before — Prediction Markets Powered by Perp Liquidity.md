# Before — Prediction Markets Powered by Perp Liquidity

Dec 6, 2026 · @Demian Pyrih

## Overview

Before turns every perpetual futures market on Phoenix into unlimited prediction markets of the form "Will SOL hit $85 before it hits $67?" — with no market creation, no oracle, no resolution disputes and no liquidity of its own.

The user sees a simple prediction-market screen: a question, a probability, a stake and a payout. Under the hood, each bet is a real Phoenix perp position with isolated margin plus an attached take-profit and stop-loss. The price itself resolves the market.

The core insight: **a perp bracket order is mathematically a first-touch prediction market.** The "odds" are just the geometry of the two price levels. This lets Before combine both themes of the Solana Perps and Prediction Markets hackathon in one product: prediction-market UX on top of perp liquidity.

## How it works

A $10 bet on "SOL hits $85 before $67" pays about $20 at a 33% implied probability, and can never lose more than the $10 stake.

**Worked example.** SOL trades at $73. The user picks two levels: $85 (up 16.4%) and $67 (down 8.2%). The screen shows: "$85 before $67? 33% likely. Stake $10, win $20."

When the user confirms, Before builds one transaction on Phoenix:

| Leg | Setting | Result |
| --- | --- | --- |
| Isolated long | \~$122 notional (\~12x), isolated margin = the $10 stake | Max loss is capped at the stake |
| Take-profit | Trigger at $85 (+16.4%) | Win of \~$20 |
| Stop-loss | Trigger at $67 (−8.2%) | Loss of \~$10 |

A "below first" bet is the same structure with a short position.

**The math.** If price moves like a driftless random walk, the chance of touching the upper level first depends only on the two distances. With upper distance *a* and lower distance *b*:

```latex
P(\text{upper first}) = \frac{b}{a + b}
```

In the example: 8.2 / (16.4 + 8.2) = 33%. The payout ratio of the bracket is a / b = 2 : 1, which is exactly the fair payout for a 33% event. So the bracket order is a fairly priced first-touch prediction market before fees and funding.

**Sizing.** Notional is set so the stop-loss distance times notional equals the stake: notional = stake / b. Payout = notional × a. Displayed odds and payout are always shown net of trading fees and expected funding.

## Why it matters

Short-duration crypto up/down bets are the fastest-growing prediction-market product, and Before removes their main limits.

On Polymarket, 5- and 15-minute up/down markets make up about 74% of monthly crypto market volume ([Messari](https://messari.io/report/a-game-of-volatility)). Combined daily volume of these ultra-short bets across Polymarket and Kalshi is around $70 million ([crypto.news](https://crypto.news/on-polymarket-and-kalshi-five-minute-crypto-bets-now-dominate-prediction-flows/)). Demand is proven.

The current products have clear weaknesses:

- **Fixed windows and few assets.** Markets exist only for set time slots and a handful of coins.
- **Thin, mispriced books.** More than half of YES/NO pairs trade below $1 combined (median about $0.988), and bots extract that spread ([Blockworks Research](https://blockworks-research.beehiiv.com/p/15-minute-markets)).
- **Rising fees.** Polymarket added per-trade fees on 15-minute contracts and is extending fees of up to 1.56% across crypto markets ([crypto.news](https://crypto.news/on-polymarket-and-kalshi-five-minute-crypto-bets-now-dominate-prediction-flows/)).

Before offers any asset Phoenix lists, any price levels, at any moment, backed by a deep on-chain order book. Users can cash out early, and there is never a resolution dispute because price settles every bet.

## Fit with the hackathon and judges

Before is built to score on every judging criterion and to matter to each of the three judging partners.

The [Perps and Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets) judges ask whether a project could be a real product with real users. They look for a clear user and problem, a working end-to-end demo, a reason to be on Solana, and quality of execution.

| Criterion | How Before answers it |
| --- | --- |
| Clear user and problem | Prediction-market users who want fast price bets without thin books, fixed windows and rising fees |
| Working end-to-end demo | Real bets on mainnet against real Phoenix liquidity from day one |
| Why Solana | On-chain order book, fast and cheap transactions for short bets, wallet-native signing, Blinks for sharing |
| Execution quality | One clean formula, one transaction per bet, honest net-of-fees odds |
| Both hackathon themes | Prediction-market UX on top of perp liquidity |

| Judge | Why they care |
| --- | --- |
| Phoenix | Before brings a new audience — prediction-market users — into its order book, using its isolated margin and conditional orders exactly as designed |
| Solflare | The wallet already offers 65+ leveraged markets through Phoenix; a simple "bet mode" is a ready-made mobile feature it could embed |
| World | A mass-market product that people with no trading experience understand in seconds |

## Product features

The core is the bet; everything around it is the standard layer a serious product needs.

**Core**

- **Market screen.** Pick an asset, drag two levels on a live price chart, see probability and payout update in real time.
- **One-tap bet.** One transaction opens the isolated position with take-profit and stop-loss attached.
- **Cash out now.** Close any bet early at the current price, like selling a prediction-market share.
- **Net odds.** Probability and payout always shown after fees and expected funding.

**Around the core**

- **Wallet connection.** Solflare, Phantom and other Solana wallets.
- **My bets.** Live progress toward each level, open and settled bets, PnL.
- **Analytics.** Bet history, win rate, PnL by asset and over time.
- **Alerts.** "Price is 2% from your level", "Your bet settled".
- **Live feed and leaderboard.** Public stream of real mainnet bets and top players — visible proof of usage.
- **Social sharing.** Share any bet as a Solana Blink on X or Telegram so friends can take the same bet in one click.
- **AI assistant (optional).** "What are the odds SOL reaches $90 this week?" returns a ready-to-place bet.

## Tech stack

Before needs no custom exchange: Phoenix already provides every primitive the product relies on.

| Component | What to use | Role in Before |
| --- | --- | --- |
| Perp venue | Phoenix via the Rise SDK (`@ellipsis-labs/rise` for TypeScript, `phoenix-rise` for Rust) | Liquidity and execution for every bet |
| Isolated margin | Phoenix isolated order endpoints | Caps each bet's max loss at the stake |
| Take-profit / stop-loss | Phoenix conditional orders attached to positions or isolated limit orders | The two levels that resolve the bet |
| Market data | Phoenix REST (`perp-api.phoenix.trade`) and WebSocket | Live prices, order book depth, funding, candles |
| Builder fees | Phoenix Flight builder codes | Revenue on every bet |
| RPC | Helius (free Developer plan for one month) and OrbitFlare (free for one week) | Reliable chain access |
| Wallets | Solana wallet adapter: Solflare, Phantom | Signing every bet |
| Sharing | Solana Actions / Blinks | One-click bets from X and Telegram |
| Frontend | React / Next.js with a live chart | Market screen, my bets, analytics |
| Testing | Rise SDK LiteSVM testing, Solana Playground | Local tests before mainnet |

Reference: [Phoenix docs index](https://docs.phoenix.trade/llms.txt), including take-profit/stop-loss, order types, accounts, leverage tiers, fees and builder codes.

## Business model

Before earns a builder fee on every bet from day one, through Phoenix Flight builder codes.

Revenue scales with betting volume, not with liquidity Before has to provide. Phoenix carries the market risk and the order book; Before owns the user, the interface and the bet format. Partners such as wallets can embed the bet mode and share fees.

## Risks and open questions

Five known risks shape the design; none blocks the core product.

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Slippage on stop-loss | Loss can slightly exceed the planned amount in fast moves; wins can be slightly smaller | Isolated margin caps loss at the stake; show the range honestly in the UI |
| Leverage tier limits | Narrow ranges need high leverage that Phoenix risk tiers may not allow | Only offer ranges the current tier permits; read Phoenix market parameters |
| No time-boxed expiry | A "by Friday" market needs an automatic close, but trading delegation or session keys are not documented by Phoenix | Launch with first-touch bets plus "cash out now"; ask Phoenix whether delegation exists |
| Fees and funding | Erode expected value on longer bets | Show probability and payout net of fees and expected funding |
| Prior art | A similar "binary bets on perps" product may already exist on Solana | Check past entries in Colosseum Copilot |

## Demo scope

The demo shows real bets on mainnet, end to end, with real users.

- **Market screen** with asset picker, two draggable levels on a live chart, live probability and payout.
- **One transaction** per bet: isolated order plus take-profit and stop-loss through the Rise SDK, signed in Solflare or Phantom.
- **My bets** with live progress toward each level and a "cash out now" button.
- **Public feed** of real mainnet bets as proof of usage.
- **Submission** with GitHub repo, live demo link and a video of up to 3 minutes: problem, user, live demo, why Solana, what's next.

## Sources

- [Perps and Prediction Markets hackathon page](https://hackathons.solana.com/hackathons/perps-and-prediction-markets)
- [Phoenix docs index](https://docs.phoenix.trade/llms.txt)
- [Phoenix Rise SDK skill](https://skills.sh/sendaifun/skills/phoenix)
- [Messari: A Game of Volatility](https://messari.io/report/a-game-of-volatility)
- [Blockworks Research: 15-minute markets](https://blockworks-research.beehiiv.com/p/15-minute-markets)
- [crypto.news: five-minute crypto bets dominate prediction flows](https://crypto.news/on-polymarket-and-kalshi-five-minute-crypto-bets-now-dominate-prediction-flows/)
