# Submission form: draft answers

Form: https://hackathons.solana.com/hackathons/perps-and-prediction-markets (closes **Tue 8 Dec 2026, 21:00 UTC**; submit by 18:00 UTC). Track: **main track** (Perps & Prediction Markets). The pm-AMM bounty does not fit Before; don't enter it.

The exact form fields are not known in advance. Map these answers to whatever the form asks. Replace every `<…>` and re-check the numbers against the live app on the day.

---

**Project name:** Before

**One-liner (≤ 100 chars):** Bet on which of two prices a coin hits first. Every bet is a real Phoenix order.

**Tagline:** Price targets, not timers.

**Links** (the form needs at least one; give all, `/proof` first):
- Proof of real mainnet bets: `https://<domain>/proof`
- Live app: `https://<domain>`
- Video (3 min): `<link>`
- GitHub: `<link, if published>`
- Example bets on Solscan: WON `<…>` · LOST_STOP `<…>` · CASHED_OUT `<…>`

**Short description (≈ 50 words):**
Before turns Phoenix perps into first-touch prediction markets. "Will SOL hit $70 before $58?" You see the chance, what you get back if right and if wrong, and that your stake is the most you can lose. One wallet signature opens an isolated Phoenix position with both exits attached; Phoenix's mark price settles it.

**Long description:**

*Problem.* Short crypto up/down markets are the busiest prediction markets, but they are fixed time windows on a few coins. People actually think in price targets ("SOL goes to $70 before it drops to $58"). Perp exchanges have the liquidity for that view, but they speak leverage and liquidation, and a naively sized position gets liquidated before its stop.

*Solution.* For a driftless price, the chance of touching U before L is (P0 − L)/(U − L). A perp position with a target at U and a stop at L pays off in exactly that ratio before fees, so a bracket on a perp *is* a first-touch prediction market. Before shows it that way:
"34% chance · Stake $10 · If $70 first: get back ~$21.79 · If $58 first: get back $3.58 · Worst case $0 · Fees + est. funding ≈ $0.30" (numbers re-quoted live).

*How.* One Solana transaction, signed once by the user's wallet: deposit (if needed), an isolated Phoenix market order and a target/stop bracket, routed through Phoenix Flight with our builder code, plus a memo. The position is sized so liquidation stays at least 1% beyond the stop at the worst allowed fill **and** after a stressed funding drain over the 90th-percentile settle time, and the stop's execution limit is clamped at the bankruptcy price, so the stake is the maximum trading loss. Phoenix executes the exits; Before has no pool, no resolution oracle and holds no funds. Users track bets live (tug-of-war bar, live chance), cash out at any time, share a bet as a link, and see every bet on `/proof`.

*Users.* Prediction-market bettors outside the US/UK/CA who want any level and a known max loss; Solana holders new to perps; callers who want to prove a call and let friends take it.

*Business.* Phoenix Flight builder fee, 5 bps per side: about $0.09 on a $10 bet (≈ 0.6–1% of stake). No market risk.

**Why Solana:** an on-chain order book with isolated margin and bracket orders (Phoenix), one ~1 KB transaction with an address lookup table for deposit + open + both exits, sub-cent fees for $5–100 bets, wallet-native signing on desktop and mobile in-app browsers, shareable links.

**Partners used:**
- **Phoenix:** REST instruction builders (`place-isolated-market-order-enhanced` with `greaterTrigger`/`lessTrigger`, `cancel-conditional-order`, reduce-only close, API onboarding), market data, positions and trader state; `@ellipsis-labs/rise` 0.13.0 for deposits; Flight builder code (5 bps). We share our Phase 0 SDK findings with the Phoenix team.
- **Solflare:** listed first in connect; works in the Solflare in-app browser and deep links on mobile. Solflare Perps already routes to Phoenix, so a bet mode fits rails they run.
- **Helius / OrbitFlare:** RPC for simulation, sending and confirmation.
- **World:** not integrated in the MVP (World ID badge for leaderboards is on the roadmap). We don't claim a mini app.

**What was built during the hackathon:** all of the code: the bet math library with a Python reference and golden/property tests, the Phoenix client and unsigned transaction composer, the database, the web app and API, settlement reconciliation, the share/OG pages, `/proof`, `/stats`, and the operator CLIs for the mainnet spike. Pre-existing: the idea document and the design files.

**Open-source components:** Next.js, React, Tailwind CSS, @solana/kit, wallet-standard, @ellipsis-labs/rise, lightweight-charts, Drizzle ORM, PGlite, postgres.js, Zod, Vitest.

**Traction at submission:** `<N>` real bets from `<N>` distinct wallets, `<N>` settled (WON + LOST_STOP + CASHED_OUT), liquidations **0**. Canary (team test) bets: `<N>`, labelled on `/proof`. Friends' bets funded by: `<who>`.

**For judges in the US, Canada or the UK:** Phoenix's Terms restrict these regions, so you will see simulation mode: live quotes and a simulated bet, never a transaction. `/proof` and the video show the real mainnet flow.

**Honest limits:** one open bet per coin per wallet (MVP); first bet per coin pays a little SOL rent (shown); withdrawing from Phoenix to the wallet costs $0.50 (shown) and is done on Phoenix; if price gaps past the stop, the stake is lost (never more); settlement time depends on how far the levels are (median shown on the ticket); Terms, Privacy and Risk pages are drafts pending counsel.

**What's next (V1, 3–4 weeks):** concurrent bets on the same coin via explicit isolated subaccounts, a sponsor fee payer, more 24/7 markets, alerts (push/Telegram), responsible-gambling limits, a World ID-verified leaderboard, a bet mode embedded in wallets, and time-boxed bets once Phoenix confirms delegated close authority.

**Team:** `<names / handles>` (PLAN Q-T1). Contact: `<email or handle>`.
