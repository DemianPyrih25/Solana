# Before

**Bet on which of two prices a coin hits first.**
"Will SOL hit $70 before $58?" Before shows the chance and exactly what you get back either way *before* you bet, and you can't lose more than your stake. Each bet is designed as a bracketed perp order on Phoenix's mainnet order book.

> **Hackathon deploy: demo mode.** The app runs on live Phoenix prices with a $100 demo balance stored in your browser. Real execution is built and tested offline but **switched off in this deploy, and no real bets have been placed yet** (see [Execution status](#6-execution-status)).
>
> | | |
> |---|---|
> | Live app | https://solana-green-pi.vercel.app |
> | Try the demo | https://solana-green-pi.vercel.app/markets?demo=1 |
> | Source code | https://github.com/DemianPyrih25/Solana |
> | 3-minute video | https://youtu.be/rHWBCRA0WIw |
>
> In the US, Canada, the UK or a sanctioned region you will also see a **simulation mode** banner (live quotes, no transaction). This follows Phoenix's Terms of Service (§2.2), see [Compliance](#compliance-and-honest-limits). The demo works everywhere.

Tagline: *Price targets, not timers.*

<p align="center">
  <img src="docs/screenshots/home-light.jpg" alt="Before home page: live SOL chart with a target and a floor line, and the bet card" width="100%">
</p>

| Market screen: drag two prices, see both outcomes | "Why 33.6%?": 1,000 simulated paths explain the chance |
|---|---|
| ![Market screen](docs/screenshots/market-sol.jpg) | ![Why the chance is what it is](docs/screenshots/why-chance.jpg) |
| **Markets: suggestions closest to a coin flip** | **Dark theme** |
| ![Markets](docs/screenshots/markets.jpg) | ![Home, dark theme](docs/screenshots/home-dark.jpg) |

Try it without a wallet: open [the demo](https://solana-green-pi.vercel.app/markets?demo=1) (or add `?demo=1` to any page) for a $100 demo balance on live Phoenix prices, stored only in your browser and never on-chain. Demo bets can be fast-forwarded: a ~10-second simulated price path from the live price, with the coin's real volatility, settles them at the target or the floor.

---

## 1. The problem

Short-window crypto "up or down" markets are the busiest prediction markets, but they are **fixed windows on a few coins**: a 5-minute or 1-hour timer decides the outcome, not the view you actually hold ("SOL goes to $70 before it drops to $58"). Perp exchanges have the deep liquidity to express that view, but they speak in leverage, margin and liquidation, and a naive position can lose more than the user expects.

## 2. The user

- **Prediction-market bettors outside the US/UK/CA** who bet short crypto moves and want any level, any time frame, a known max loss and a cash-out button.
- **Solana holders new to perps** who want a small, understandable bet on a coin they follow, in prediction-market words.
- **Crypto Twitter callers** who want to prove a call and let friends take the same bet (share pages `/b/<code>`, once real bets are live).

## 3. How it works

This is the execution design. In the hackathon deploy, steps 2–5 run as a demo in the browser on live prices; the math and the numbers shown are the same.

1. **Ask.** Pick SOL, ETH or BTC and drag two lines on the live mark-price chart: a target and a stop.
2. **Sign once.** One wallet signature sends one Solana transaction. It moves the stake into a separate *isolated* Phoenix account, opens a perp position sized so that liquidation stays beyond the stop, and attaches both exits (target and stop) as one bracket.
3. **Wait or cash out.** A tug-of-war bar shows the live chance; you can cash out at any time at the live value.
4. **Price settles it.** Phoenix fires whichever exit order the mark price touches first. Before runs no resolution oracle, has no dispute step and holds no funds.
5. **Money back.** Proceeds return to your Phoenix account ("Before balance"); bet again or withdraw.

### The math (PLAN §4)

**Chance (from price distance).** For a driftless price, the probability of touching the upper level U before the lower level L from the current mark P0 is

```
P(up first) = (P0 − L) / (U − L)
```

A perp position with a take-profit at U and a stop at L pays more when the far level is hit and less when the near one is hit, in exactly the ratio that makes the bet fair before fees and funding. So a perp bracket **is** a first-touch prediction market, and the order book provides the liquidity.

**Sizing that can't be liquidated before the stop.** The naive sizing (notional = stake / distance) liquidates *above* the stop for most bets (the idea doc's own $73, $85/$67 example liquidates at $68.43, above the $67 stop). Before sizes every bet so that, at the **worst allowed fill** P_in = P0·(1+ε) and after a **stressed funding drain** φ_s over the 90th-percentile settle time H, the liquidation price stays at least δ = 1% beyond the stop:

```
D     = (1 − L*/P_in) + (m + f)·L*/P_in + f + φ_s·H        L* = L·(1 − δ)
N     = min(C / D, C·Lmax / (1 + f·Lmax), exchange caps)    // notional
check : P_liq,H = (q·P_in − (C − f·N − φ_s·N·H)) / (q·(1 − m)) ≤ L*
```

The stop's execution limit is clamped at the bankruptcy price, so a stop fill can never lose more than the stake. Every build re-checks this at the current mark and against Phoenix's own liquidation estimate (shifted to the worst fill) before a transaction is returned.

**What the user sees** is net of trading fees (taker 3.5 bps + builder 5 bps, each side) and expected funding:

```
If U first: get back R_win  = C + W        (with an "at least" amount from the target's execution limit)
If L first: get back R_lose = C − Lo       (the leftover safety buffer)
Price gaps past L:   $0                    (worst case: the stake, never more)
Fees + est. funding  = (1 − P)·Lo − P·W  (minus the expected value), shown as its own line
```

**Example** (PLAN §4.8; SOL mark $62.03, σ 4.6%/day): *SOL $70 before $58, stake $10*
> **33.6% chance** (from price distance) · Stake $10 · **If $70 first: get back ~$21.79** (at least $21.27) · **If $58 first: get back $3.58** · Worst case (price gaps past $58): $0 · Fees + est. funding ≈ $0.30 · Half of bets like this settle within ~3 days.

Under the hood: a 1.52 SOL isolated long (9.4x), target sells at $70, stop sells at $58 with limit $56.31; liquidation ≈ $56.83 and stays below $57.42 even with 0.1%/day funding for 8 days. The main screens never say leverage, long/short, margin, liquidation or PnL; that lives in an "Under the hood" drawer.

The math has one source of truth: [`packages/core`](packages/core) (TypeScript, zero dependencies), a port of the Python reference [`packages/core/reference/bet.py`](packages/core/reference/bet.py) with golden tests (1¢ tolerance) and property tests (for example: a test that fails if the liquidation check uses P0 instead of the worst fill; the stop never executes beyond bankruptcy).

## 4. Why Solana

- **An on-chain central limit order book (Phoenix)** with isolated margin and bracket conditional orders: the exits live on the exchange, so Before needs no keeper, pool, market maker or resolver.
- **One ~1 KB transaction** (with our address lookup table) carries deposit, isolated open, both exits and a memo, signed once by the user's wallet.
- **Sub-cent fees and ~400 ms blocks** make $5–$100 bets and instant cash-outs practical.
- **Wallet-native signing** (Solflare, Phantom, Backpack, including mobile in-app browsers) and shareable links.
- **Builder fees via Phoenix Flight** are the business model: 5 bps per side on volume Before routes, with no market risk.

## 5. Architecture

```
Browser (Next.js 16, React 19)
  │ quote / build / submit                         wallet signs (user is fee payer and sole signer)
  ▼
API (Next.js route handlers on Vercel) ───────▶ Phoenix REST: /v1/ix/* instruction builders, markets, candles,
  │   never trusts client numbers:                 funding, positions, trader state
  │   re-quotes, guards, §4.4 checks,  ─────────▶ Solana RPC (Helius; public mainnet fallback for reads/simulation):
  │   program allow-list, simulate                 simulate, send, confirm, priority fee, ALT
  ▼
Postgres (Supabase; embedded PGlite locally) ◀── reconcile on read + 1-minute cron (/api/cron/reconcile)
                                                   (the hackathon deploy runs with no database: real bets are off)
```

| Path | What |
|---|---|
| [`packages/core`](packages/core) | Bet math (PLAN §4): probability, hitting times, sizing, outcomes, order levels, cash-out and hold value, guards. Zero dependencies |
| [`packages/phoenix`](packages/phoenix) | Typed Phoenix REST client (from the vendored OpenAPI spec) and the **unsigned** transaction composer: bracket open, cancel + reduce-only close, API onboarding, allow-list check, simulate |
| [`packages/db`](packages/db) | Drizzle schema and migrations (users, quotes, bets, bet_events, shares, events, alerts). Postgres via `DATABASE_URL`, otherwise embedded PGlite |
| [`apps/web`](apps/web) | Next.js App Router UI and API: landing, markets, market screen with draggable levels and ticket, My Bets, `/proof`, `/stats` and the leaderboard (hidden until real bets exist), share page `/b/<code>` with OG image, FAQ, Terms/Privacy/Risk drafts |
| [`tools`](tools) | Operator CLIs: Phase 0 mainnet spike (T1–T9) and address-lookup-table creation; dry run by default (PLAN calls this folder `scripts/`) |

**Transaction safety.** The server never holds user keys or funds and never signs a bet. Every returned transaction has the user as the only signer and fee payer, is simulated first, and passes a program allow-list (ComputeBudget, Phoenix, Flight, Ember, Token, ATA, System, Memo); instructions coming from Phoenix's order builders may only call Phoenix, Flight or Ember. The browser checks the allow-list and the `before:v1:<betId>` memo again before asking the wallet to sign. A posted signature only counts once the chain shows it was paid by the bet's wallet and carries that bet's memo.

**Settlement** (PLAN §4.9). Each bet moves through `PENDING → OPEN → WON | LOST_STOP | CASHED_OUT | LOST_LIQUIDATED | …`, read from Phoenix positions (`closeReason`, `netPnl`) on every page read and by a 1-minute cron. The watchdog raises "Cash out recommended" when a stop leg disappears, the position shrinks or the live liquidation price comes within 0.5% of the buffer.

## 6. Execution status

- **Built and tested offline:** the unsigned transaction composer (deposit, isolated open, bracket exits, memo), the sizing and liquidation checks, and settlement reconciliation from Phoenix positions. A dry-run bet transaction of **926 bytes** (with our address lookup table) matches a live mainnet simulation of the same instructions.
- **Switched off in this deploy:** the server refuses every real-bet route (`503 REAL_BETS_DISABLED`) unless `NEXT_PUBLIC_REAL_BETS` is set, and the UI offers the demo instead of a wallet flow. `/proof` and the leaderboard stay hidden until a real mainnet bet exists.
- **No real bets yet.** The builder is based in the UK, a region restricted by Phoenix's Terms, so the live mainnet run (Phase 0 spike, canary bets, Flight builder registration) was not performed. The tooling for it is in [`tools/`](tools) and runs as a dry run by default; [`tools/README.md`](tools/README.md) lists the tests (T1–T9).

## 7. How to run

Requirements: Node 24, pnpm 10. Windows, macOS or Linux.

```sh
pnpm install
pnpm dev                      # http://localhost:3000 (embedded PGlite database, public mainnet RPC for reads)
pnpm -r typecheck
pnpm -r test                  # core, phoenix, db, tools, web (vitest)
pnpm --filter @before/web lint
pnpm --filter @before/web build
```

Everything runs locally with no accounts or keys. The hackathon deploy on Vercel runs the same way with no `DATABASE_URL` (demo-only mode: no database connection, real-bet routes off, empty `/proof` and stats). Locally: without `DATABASE_URL` the database is embedded PGlite under `.data/pglite`; without `HELIUS_RPC_URL` reads and simulations use the public mainnet RPC; `NEXT_PUBLIC_USE_MOCKS=1` serves labelled mock data with no network at all. Quotes are live from Phoenix. Building a real bet transaction needs `FLIGHT_BUILDER_AUTHORITY` (otherwise `POST /api/bets` answers `503 NOT_CONFIGURED`). `next start` locally needs `GEO_ALLOW_UNKNOWN=1` because there are no geo headers. Configuration is in [`.env.example`](.env.example); copy it to `.env.local` at the repo root. Deployment and every environment variable: [docs/STATUS.md](docs/STATUS.md#3-deployment-vercel).

Opt-in live checks (read-only GETs plus builder calls and `simulateTransaction` for a public key; nothing is signed): `PHOENIX_LIVE=1 pnpm --filter @before/phoenix test`.

## 8. Honest status (PLAN §2 steps)

Status at submission (2026-12-08). See [docs/STATUS.md](docs/STATUS.md) for test results and the runbook.

| # | Step | Status |
|---|---|---|
| 1 | Phoenix questions, Flight builder registration, RPC keys, test wallets | **Not done** (builder in the UK, restricted by Phoenix's Terms) |
| 2 | Phase 0 mainnet spike T1–T9 | **Tooling done** (`tools/`, dry-run by default); live run not performed |
| 3 | Core math, reference + TS port, golden and property tests, `/api/markets`, `/api/quote`, canary mode | **Done** |
| 4 | Seed canary bets (WON, LOST_STOP, CASHED_OUT) | Not done (needs step 2) |
| 5 | Web app: connect (Solflare first), attestation, geo, onboarding, market screen, ticket, one-signature bet, success card | **Built**; tested against recorded Phoenix responses and simulation; real execution switched off in the deploy |
| 6 | My Bets: lazy settlement, tug-of-war, cash out, collect, settled list, PENDING_UNKNOWN | **Built**; settlement tested on constructed fixtures; live in demo mode |
| 7 | `/proof` page and README | **Built**; `/proof` hidden until real bets exist |
| 8 | Feature freeze, settled examples captured | Settled examples: demo only |
| 9 | P1: simulation mode, share page + OG image, support/FAQ, Terms/Privacy/Risk drafts, feed polling, funding helper (Jupiter SOL → USDC link), events, `/stats` | **Built** |
| 10 | Friends' bets | Not done (no real bets) |
| 11 | Video, README | README done; video linked at the top |
| 12 | Submit | This submission |

**Not built for the MVP:** in-app withdraw to wallet (use the Phoenix interface; the $0.50 fee is shown everywhere), Flight onboarding paid by Before (API onboarding is used: one extra signature the first time), Solana Actions, World ID, background worker with WebSockets.

## Compliance and honest limits

- **Restricted regions.** Phoenix's Terms (§2.2–2.3) restrict the US, Canada, the UK and sanctioned territories, and ban VPNs. Before geo-blocks those regions server-side on every build and submit endpoint, requires an 18+/not-restricted/no-VPN attestation signed by the wallet, and gives restricted visitors **simulation mode** (live quotes, never a transaction). Before is an independent interface; orders execute on Phoenix.
- **Max trading loss = the stake.** Network/setup costs (SOL rent on the first bet per coin, priority fees) and Phoenix's $0.50 withdrawal fee are shown separately, in dollars, before the bet.
- **Gap risk.** If price jumps past the stop so fast that it can't fill, the bet is liquidated and the user gets back $0 (never less). The guardrail metric is liquidations = 0.
- **One open bet per coin per wallet** (MVP), checked against Phoenix positions.
- **Settlement time is not fixed.** It depends on how far the levels are; the ticket shows the median ("half settle within ~X").
- **Chance is a model.** It assumes a driftless price; it is labelled "from price distance".
- **Not legal advice.** Terms, Privacy and Risk pages are drafts pending counsel review; no prizes, bonuses or deposit matches.
- **Canary bets** (operator wallets, close levels for fast settlement) would be flagged in the database and labelled on `/proof`. None have been placed, and no friends' bets either.

## Built during the hackathon

All code in this repository was written during the hackathon. Pre-existing: the idea document ([`docs/idea.md`](docs/idea.md)) and the design files in [`design/`](design) (`design.pen`, images, shaders).

**Open-source components:** Next.js, React, Tailwind CSS, `@solana/kit` and `@solana-program/*`, wallet-standard, `@ellipsis-labs/rise` 0.13.0 (Phoenix SDK, pinned), TradingView `lightweight-charts`, Drizzle ORM, PGlite, postgres.js, Zod, Vitest, tsx.

**Thanks:** Phoenix (order book, isolated margin, bracket orders, Flight builder codes), Helius and OrbitFlare (RPC credits).

## Repository structure

```
apps/web/          Next.js site + API (UI, bet lifecycle, settlement, demo mode)
packages/core/     pricing engine: chance, sizing, outcomes, cash-out (single source of truth)
packages/phoenix/  Phoenix REST client + unsigned transaction composer
packages/db/       Drizzle schema, migrations, repository (Postgres or embedded PGlite)
tools/             operator CLIs (Phase 0 mainnet spike, lookup-table creation)
design/            design.pen (open in pen.dev) + its shaders/, scripts/, images/, data/
docs/              PLAN.md (spec), STATUS.md (status + runbook), idea.md, submission/, screenshots/
```

- `design/shaders/*.glsl` are also used by the site: `apps/web/tools/copy-shaders.mjs` copies them into `apps/web/public/shaders/` before `dev` and `build`.
- Secrets go in a single root `.env.local` (gitignored; template [`.env.example`](.env.example)).
