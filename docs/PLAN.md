# Before — Complete Project Plan

**How to read this:** Read §1 to understand the product and §2 to see exactly what to build by Dec 8 and in what order. §3 lists the decisions that are fixed. §4 holds the math and order logic the code implements. Everything after that is reference: flows, architecture, phase details, submission, business, risks, metrics. Anything not confirmed against a source is marked **UNVERIFIED** and appears again in §11.4 (open questions) or the Phase 0 spike (§8.1).

**Version** v1.1 (2026-12-06), final plan after review. **Deadline:** submissions close **2026-12-08 21:00 UTC** (Tue 8 Dec, 4:00pm ET; https://hackathons.solana.com/hackathons/perps-and-prediction-markets). **Sources:** the idea doc (`Before — Prediction Markets Powered by Perp Liquidity.md`), the Phoenix OpenAPI spec (https://docs.phoenix.trade/openapi/phoenix-public-api.json, checked 2026-12-06), live Phoenix API responses from 2026-12-06, the `@ellipsis-labs/rise@0.13.0` npm tarball (type declarations and CHANGELOG checked), and the docs cited inline. All numbers in this plan come from the reference algorithm in Appendix A, run with SOL mark = $62.03.

---

## 1. The essence

### 1.1 One sentence

**Before lets you bet on which of two prices a coin hits first. You see the chance and exactly what you get back either way before you bet, you can't lose more than your stake, and every bet is a real order on Phoenix's mainnet order book.**

### 1.2 The life of one bet, in five steps

1. **Ask.** The user picks a coin and two prices: "Will SOL hit $70 before $58?" Before shows the chance (34%), what they get back if right, what they get back if wrong, and that the stake is the most they can lose.
2. **Sign once.** One wallet signature sends one Solana transaction. It moves the stake into a separate isolated Phoenix account, opens a perp position sized so that liquidation stays beyond the stop, and attaches two exit orders: a target at one price and a stop at the other.
3. **Wait or cash out.** Phoenix's mark price moves. The user watches a tug-of-war bar and the live chance, and can cash out at any time at the live value.
4. **Price settles it.** Phoenix fires whichever exit order the mark price touches first. Before runs no oracle, has no resolution step and holds no funds.
5. **Money back.** The proceeds return to the user's Phoenix balance ("Before balance"). The user can bet again or withdraw to their wallet (Phoenix charges a withdrawal fee, shown up front).

### 1.3 One example in plain words

SOL is at $62.03. You stake **$10** on "SOL hits **$70** before **$58**".
- Chance: **33.6%**. $70 is 12.9% away and $58 is 6.5% away, and the closer price is more likely to be hit first.
- If $70 comes first, you get back **about $21.79**.
- If $58 comes first, you get back **$3.58**. Before sizes the bet so the stop fires before liquidation, which leaves a safety buffer in your account.
- If price jumps past $58 so fast that the stop can't fill, you get back **$0**. That is the worst case: you lose your stake and nothing more.
- Fees plus expected funding cost about **$0.30** on average. Half of bets like this settle within about 3 days.

Under the hood this is a 1.52 SOL isolated long (9.4x): the target sells at $70 and the stop sells at $58. The user never sees those words on the main screens.

### 1.4 Why it is a prediction market

If price moves like a driftless random walk, the chance of touching U before L is **P = (P0 − L)/(U − L)**. A bracket (target at U, stop at L) pays more when the far level is hit and less when the near level is hit, in exactly the ratio that makes the bet fair before fees and funding. So a perp bracket *is* a first-touch prediction market. Liquidity comes from Phoenix's order book, so Before needs no market creation, no market makers and no resolution.

### 1.5 The framing we use everywhere

This replaces the "¢ price" framing.
- **Main ticket:** *Chance %* · *Stake $X* · *If U first: get back $Y* · *If L first: get back $Z* · *Worst case (price gap): $0* · *Fees + est. funding $C*.
- **No ¢ price on main screens.** A prediction-market user reads "$10 at 35¢" as 28 shares paying $28 or $0, which is not what happens here. The ¢ figure appears only in the "Under the hood" drawer, labelled "$6.42 at risk to win $11.79 = 35.3¢ per $1 of payout".
- **Never on main screens:** leverage, long/short, margin, liquidation, perp, PnL (vocabulary in §5.3).

### 1.6 What to highlight (landing, ticket, share card, README, video)

- **"Which comes first?"** Every bet is a question between two prices. Tagline: *"Price targets, not timers."*
- **Max trading loss = your stake, shown before you bet.** Network/setup costs and the withdrawal fee are shown separately and never hidden.
- **Honest numbers:** the chance comes from price distance; the get-back amounts are net of trading fees and expected funding.
- **Real mainnet liquidity:** "Every bet is a real Phoenix order. No resolution oracle or dispute: settled automatically by Phoenix's mark price." Do **not** say "no oracle": Phoenix's mark price reportedly blends an oracle price with book and external prices (third-party explainer https://solanacompass.com/trading/perps/mark-price; Phoenix's official mark-price formula is UNVERIFIED). Every bet links to Solscan.
- **Cash out any time** at a live value.
- **One signature per bet.** If Phase 0 test T1 fails, the claim becomes "one signature per bet once your balance is funded" (§3, D4).

### 1.7 North-star metric

**Settled real bets from distinct wallets** (count of distinct wallets with ≥ 1 bet that reached WON, LOST_STOP or CASHED_OUT on mainnet). Guardrail: **liquidations = 0.**

---

## 2. What we build by Dec 8: the one checklist

**Team and owners.** The team composition is not stated anywhere (open question Q-T1). This plan assumes one builder (**F** = founder) working with Claude Code. If a teammate joins, give them the P1 items marked *(delegable)*. Each phase has a hard time-box in UTC; when a time-box is missed, apply its fallback and move on.

**Cut line.**
- **P0 (must ship; without it there is no submission):** quote → one-signature bet → My Bets with lazy settlement → cash out → `/proof` page with Explorer links → README → 3-minute video.
- **P1 (ship if P0 is green):** share page `/b/{code}` + OG image, landing feed (polling), simulation mode for restricted visitors, Terms/Privacy/risk drafts, funding helper ("Swap SOL → USDC" link), support link + FAQ, analytics events, `/stats`.
- **P2 (only with spare time):** technical video, Solana Actions, World ID badge, leaderboard, background worker with WebSockets, Supabase Realtime.

**Ordered steps** (each has an acceptance test):

| # | Step | Time-box (UTC) | Pri | Acceptance |
|---|---|---|---|---|
| 1 | Post the Phoenix question list (§11.4) in Phoenix Discord. Register the Flight builder (§8.1 step order), claim Helius/OrbitFlare, fund the test wallets (§8.5) | Dec 6, first 1 h | P0 | Builder registered; remaining onboarding allowance written down |
| 2 | **Phase 0 mainnet spike**: tests T1–T9 (§8.1) | until **Dec 7 00:00** | P0 | 2 Explorer links (auto-settled, cashed out); findings table in README; one-signature path chosen (A, B or C, §3 D4) |
| 3 | Write `packages/core/reference/bet.py` (Appendix A) **first**, then the TS port with golden and property tests; `/api/markets`, `/api/quote`; canary mode | Dec 7 00:00–06:00 | P0 | Tests green; quote for SOL 70/58 $10 at the §4.8 inputs matches example A within 1¢ |
| 4 | **Seed bets**: as soon as step 2 passes, place canary bets (±0.6–1%, both directions, several of each) so at least one WON and one LOST_STOP exist | Start by Dec 7 06:00; repeat as needed | P0 | ≥ 1 WON, ≥ 1 LOST_STOP, ≥ 1 CASHED_OUT on mainnet |
| 5 | Web app: connect (Solflare first), attestation, geo, onboarding, market screen, ticket, one-signature bet, success card | Dec 7 06:00–16:00 | P0 | A fresh wallet with USDC + SOL goes from first visit to a confirmed bet in ≤ 90 s with one bet signature |
| 6 | My Bets: lazy settlement (reconcile on read + cron), tug-of-war, cash out, collect, settled list, PENDING_UNKNOWN handling | Dec 7 16:00–Dec 8 00:00 | P0 | Step-4 bets display correctly; net amounts match Phoenix `netPnl` within 1¢ |
| 7 | `/proof` page (Explorer links, live states, counts); README draft | Dec 8 00:00–03:00 | P0 | Page lists every real bet with a Solscan link |
| 8 | **Feature freeze. Settled examples captured.** | **Dec 8 06:00** | P0 | Screen recordings of a WON and a cash-out exist |
| 9 | P1 items in order: simulation mode → share page → support/FAQ → Terms/Privacy/risk drafts → feed polling → funding helper → events → `/stats` | Dec 8 03:00–12:00 | P1 | Each item works on mainnet build; skipped items listed in README |
| 10 | Friends' bets (15–30, eligible regions only, real funds, disclosed in README) | Dec 7 18:00–Dec 8 12:00 | P1 *(delegable)* | Distinct-wallet count shown on `/proof` |
| 11 | Record the 3-minute pitch video (§9); finish README (§9) | Dec 8 12:00–17:00 | P0 | Video uploaded; README complete |
| 12 | **Submit** (edits are allowed until close) | **by Dec 8 18:00** | P0 | Submission confirmed; 3 h buffer remains |

**Fallbacks when a time-box is missed:**
- Phase 0 not green by Dec 7 00:00 → use the client-side flow (path B, §7.3) or the two-transaction first deposit (path C), and freeze scope to P0.
- Step 5 not green by Dec 7 20:00 → drop onboarding UI polish and use API onboarding only; drop presets except "Coin flip".
- Step 6 not green by Dec 8 04:00 → My Bets shows status from Phoenix positions read on demand, and the cash-out button only (no tug-of-war animation).

---

## 3. Decisions locked by this plan

| # | Decision | Why / source |
|---|---|---|
| D1 | **Stake = USDC moved into the isolated account = maximum trading loss.** Network/setup costs (SOL rent, priority fees) and the Phoenix withdrawal fee are shown separately, in dollars, before the bet. | Keeps the promise exact without hiding costs. Rent amounts are measured in Phase 0 (T3). |
| D2 | **The idea doc's sizing (notional = stake/b) is replaced.** Size so that liquidation stays below the stop with a 1% gap buffer, at the worst allowed entry price and after a stressed funding drain (§4.4). | With the idea doc's own example ($73, $85/$67, $10) notional is $121.67 and liquidation is **$68.43** (open fee included), above the $67 stop. Every losing bet would be liquidated. |
| D3 | The displayed chance is **P = (P0−L)/(U−L)**, labelled "Chance (from price distance)". It is gross; the get-back amounts are net. | Exact for a driftless price with continuous paths; consistent with zero expected perp PnL. |
| D4 | **One signature per bet** is the target. Phase 0 test T1 picks the path: **A**, REST builds deposit + isolated open + bracket from a zero-balance account in one transaction; **B**, client-side Rise flow (§7.3); **C**, a separate one-time funding transaction, with copy "one signature per bet once funded". | The REST builder may refuse with "Insufficient transferable funds" before any deposit exists; nothing in the OpenAPI says otherwise. |
| D5 | TP and SL are one bracket placed in the open transaction: `greaterTrigger` + `lessTrigger` + `sizePercent: 100`. Never `tpSl`. | OpenAPI `PlaceIsolatedMarketOrderRequest`: "Requires sizePercent: 100; cannot be combined with tpSl. May be paired with lessTrigger." |
| D6 | **MVP: one open bet per asset per wallet**, checked against Phoenix positions (not only our DB). V1 adds concurrent bets with explicit isolated `subaccountIndex` via the client-side flow. | The REST isolated route has no subaccount field. Rise `PlaceMarketOrderFlowParams` has `subaccountIndex`, and https://docs.phoenix.trade/sdk/accounts.md says "Isolated accounts have `max_positions = 1`" and "Pick a non-zero isolated subaccount index". Phase 0 T8 tests this. |
| D7 | MVP markets: **SOL, ETH, BTC**. V1 adds other 24/7 crypto markets. No equities, FX or commodities. | Closed sessions create gap risk. |
| D8 | Builder fee **5 bps**, set at Flight registration. | Rise exports `buildUpdateFeeIx`, so the fee appears changeable later (semantics UNVERIFIED, Q8). That Solflare's markup is entirely builder fee is UNVERIFIED. |
| D9 | MVP: **the user is the fee payer and sole signer** of bet transactions. Before pays only for Flight onboarding. A sponsor fee payer is V1. | One signer avoids multi-signer wallet warnings. Consequence: the user pays rent for the isolated child and conditional accounts; shown on the ticket (D1). |
| D10 | Wallet submit: **Phantom uses `signAndSendTransaction`** and the client posts the signature; other wallets use `signTransaction` and the server sends. Memo-based reconciliation covers both. | Phantom: signAndSendTransaction is "By far the easiest and most recommended way"; other methods "are not recommended over signAndSendTransaction" (https://docs.phantom.com/solana/sending-a-transaction). |
| D11 | Sharing = **share page with OG card**. Solana Actions/Blinks are P2/V1. | Phantom discontinued Blinks (https://docs.phantom.com/developer-powertools/solana-actions-and-blinks.md). The research pass found `dial.to` down on 2026-12-06 (re-check). |
| D12 | **Geo-block US, CA, UK and sanctioned regions; ban VPN/Tor; 18+.** Restricted visitors get **simulation mode** (no transaction) plus `/proof`. Before is an "independent interface". | Phoenix ToS §1.4, §2.1–2.3, §2.8, §4.2 (https://www.phoenix.trade/terms-of-service). §2.8 itself describes read-only access for restricted persons. §1.4 says Phoenix's restrictions apply "solely to the Company's Interface and App", so Before's compliance is Before's own job. |
| D13 | **Canary mode**: an allow-list of operator wallets may bypass the cost and minimum-distance guards (never the liquidation check). Canary bets are flagged in the DB and labelled on `/proof`. | Product guards block ranges under ~±3%, which settle in ~10 h; demo and tests need fast settlement. |
| D14 | MVP has **no long-running worker**. Settlement is reconciled on read plus a 1-minute cron. Worker with WebSockets is V1. | Phoenix executes triggers, not Before; this cuts the biggest infra item from the 50-hour window. |

---

## 4. Product logic (what the code implements)

### 4.1 Notation, units and sources

| Symbol | Meaning | Source (confirmed 2026-12-06 unless marked) |
|---|---|---|
| P0 | current **mark** price | `GET /v1/market/{symbol}/mark-price`; WS `marketStatsV2` |
| U, L | upper and lower level, snapped to tick | user |
| a = (U−P0)/P0, b = (P0−L)/P0 | distances | — |
| α = ln(U/P0), β = ln(P0/L), w = α+β | log distances | — |
| C | stake in USDC; `transferAmount` = C·1e6 (native units UNVERIFIED, Q6) | user |
| Lmax | tier-1 max leverage: SOL 25, ETH 25, BTC 40 | `GET /v1/view/exchange/markets` → `leverageTiers[0].maxLeverage` |
| m | maintenance margin per $ notional = (maintenance/100)/Lmax: SOL/ETH 2%, BTC 1.25% | same → `riskFactors.maintenance = 50` |
| f | fee per side = taker 0.00035 + builder 0.0005 = 0.00085 | `takerFee` |
| φ | funding paid by longs, fraction of notional per day. `fundingRatePercentage` is percent per `fundingIntervalSeconds` (3600): φ = rate/100 × 24. Live SOL ≈ 0.0012%/h ≈ 0.03%/day | `GET /v1/funding/{symbol}/rates` (`rates[].fundingRatePercentage`); cap `maxFundingRatePerIntervalPercentage` = 0.2113%/h for SOL |
| φ_s | **stressed** funding for sizing = max(\|φ\|, max \|φ\| over 7 days, 0.1%/day), applied to both directions. Today SOL: 7-day max 0.0035%/h ≈ 0.083%/day → φ_s = 0.1%/day | funding history |
| σ | daily volatility = stdev(ln close_t/close_{t−1}) × √24 over 30 days of 1h mark closes (SOL ≈ 4.6%) | `GET /v1/candles/{symbol}?timeframe=1h&limit=720` (`markClose`; parameter names per draft research, verify in Phase 0) |
| H | funding horizon = **90th percentile** of the hitting time (series solution, §4.2) | computed |
| δ | gap buffer beyond the stop: 1% | config |
| ε | max entry slippage: 0.3% | config |
| s_tp, s_sl | expected exit slippage for display: 2 / 5 bps on majors (book walk in V1) | config |
| tick, lot | SOL $0.01 / 0.01 SOL; ETH $0.1 / 0.001 ETH; BTC $1 / 0.0001 BTC | `tickSize`, `baseLotsDecimals`; convert with Rise `priceUsdToTicksWithMarketParams` |

Floats are for display only. On-chain values are integers (ticks, base lots, native USDC as bigint).

### 4.2 Probability and timing

```
P_up   = (P0 − L)/(U − L)          // "up first" (long) wins
P_down = (U − P0)/(U − L)          // "down first" (short) wins
E[τ]       = α·β/σ²                // mean days to first touch
E[τ | up]  = (w² − β²)/(3σ²)
E[τ | down]= β(2w − β)/(3σ²)
Survival S(t) = Σ_{n odd} 4/(nπ) · sin(nπβ/w) · exp(−n²π²σ²t/(2w²))
Median, 90th percentile (H): solve 1 − S(t) = 0.5 / 0.9
Live chance while open: same P with P0 := current mark.
```

- The τ formulas assume driftless *log* price while P assumes driftless price; the inconsistency is under 1% for these ranges. Note it in `packages/core`.
- **Display the median, not the mean:** "Half of bets like this settle within ~X; about 1 in N take over a week." Example A: mean 3.8 d, median 2.8 d, 15% settle within 1 day, 15% take more than 7 days, 90th percentile 8.3 d.
- Funding does not change P; it goes into the get-back amounts.

### 4.3 Levels, guards and limits

1. **Snap** each level to the tick (`ticks = round(price/tickUsd)`). The drag UI snaps to nice steps (SOL $0.10, ETH $1, BTC $10; fine mode = 1 tick). Recompute everything from snapped values and display snapped prices.
2. **Reject** if P0 ≥ U or P0 ≤ L at quote time or at build time.
3. **Per-level distance:** each of a, b ≥ 0.5% and ≤ 50% (bypassed for canary, minimum 0.5% still applies).
4. **Cost guard.** Overhead = π − P in probability points (π defined in §4.5; internal only). Warn above 3 points ("Close levels cost more"); block above 5 points ("Too close for SOL: widen to ≥ X%"). Canary mode bypasses the block.

   Live SOL, symmetric ±x, $10, up-first (Appendix A):

   | Range | Leverage | Overhead | Fees + est. funding | Median / mean settle | Guard |
   |---|---|---|---|---|---|
   | ±1% | 22.6x | 10.2 pts | $0.47 | 0.9 h / 1.1 h | blocked (canary only) |
   | ±2% | 18.4x | 5.2 pts | $0.39 | 3.4 h / 4.5 h | blocked |
   | ±3% | 15.5x | 3.6 pts | $0.34 | 7.7 h / 10.2 h | warn |
   | ±4% | 13.3x | 2.8 pts | $0.30 | 13.8 h / 18.2 h | ok |
   | ±5% | 11.7x | 2.4 pts | $0.28 | 21.5 h / 28.4 h | ok |
   | ±8% | 8.4x | 1.8 pts | $0.25 | 2.3 d / 3.0 d | ok |
   | ±10% | 7.1x | 1.7 pts | $0.24 | 3.6 d / 4.7 d | ok |

5. **Max duration:** block if the 90th-percentile hitting time H > 30 days.
6. **Leverage:** never above Lmax; the liquidation constraint (§4.4) sets the real leverage.
7. **Size limits:** N ≤ tier-1 `maxSizeBaseLots` and within `openInterestCapBaseLots`. q ≥ 20 lots (rounding error < 5%). Minimum stake from the lot rule is computed live: 20·lot·P_in·D. At ±5% today this is SOL ≈ $1.06, ETH ≈ $2.45 (mark $1,436.90), BTC ≈ $7.27 (mark $46,400). **Product minimum stake in MVP: max($5, lot rule)**, because fixed costs (rent, withdrawal fee) are large next to small stakes. **MVP stake cap: $100.**

### 4.4 Sizing (the core formula)

All constraints are checked at the **worst allowed fill**, with a funding drain at the stressed rate φ_s over horizon H already deducted.

**Long ("up first"; TP at U, SL at L):**
```
P_in = P0·(1+ε)                          // worst allowed entry
L*   = L·(1−δ)                           // liquidation must stay at or below this
D    = (1 − L*/P_in) + (m + f)·L*/P_in + f + φ_s·H
N_liq = C / D
N_im  = C·Lmax / (1 + f·Lmax)
N     = min(N_liq, N_im, tier/OI caps)
lots  = floor(N / (P_in·lot));  q = lots·lot;  N_w = q·P_in
P_liq,0 = (q·P_in − (C − f·N_w)) / (q·(1−m))                  // at entry
P_liq,H = (q·P_in − (C − f·N_w − φ_s·N_w·H)) / (q·(1−m))      // after stressed funding; must be ≤ L*
P_bk    = (q·P_in − (C − f·N_w − φ_s·N_w·H)) / (q·(1−f))      // bankruptcy incl. close fee
```

**Short ("down first"; TP at L, SL at U):**
```
P_in = P0·(1−ε);  U* = U·(1+δ)
D    = (U*/P_in − 1) + (m + f)·U*/P_in + f + φ_s·H
lots = floor(N/(P_in·lot)), N_w = q·P_in
P_liq,0 = (q·P_in + C − f·N_w) / (q·(1+m))
P_liq,H = (q·P_in + C − f·N_w − φ_s·N_w·H) / (q·(1+m))        // must be ≥ U*
P_bk    = (q·P_in + C − f·N_w − φ_s·N_w·H) / (q·(1+f))
```

**Mandatory checks before returning a transaction:**
1. Recompute §4.4 at the current mark; require P_liq,H ≤ L* (long) or ≥ U* (short).
2. Call `POST /v1/ix/place-isolated-market-order-enhanced` and read `estimatedLiquidationPriceUsd` (field confirmed in OpenAPI `PlaceIsolatedMarketOrderEnhancedResponse`). It probably assumes the expected fill, not the worst one (UNVERIFIED), so shift it by our own (P_liq at P_in − P_liq at P0) and require the shifted value to meet the same bound.
3. If either fails: N ← 0.97·N and rebuild, up to 3 times; otherwise refuse with "Can't place this bet safely right now."
4. **After the fill**, read the real entry and collateral from `traderState`/positions. If the real liquidation price is inside the buffer (alert condition), raise an ops alert and show the user "Cash out recommended".

### 4.5 Get-back amounts, fees and funding (displayed net)

Display uses the expected fill P_f = P0 and **spot** funding φ (sizing used φ_s). The success card recomputes everything at the actual fill.

**Long:**
```
W  = q·(U(1−s_tp) − P_f) − f·N − f·q·U(1−s_tp) − φ·N·E[τ|up]
Lo = min(C, q·(P_f − L(1−s_sl)) + f·N + f·q·L(1−s_sl) + φ·N·E[τ|down])
W_min = same as W with U(1−0.005) (TP execution limit)            // "at least"
```
**Short:** mirror, with funding sign +φ for shorts (shorts receive when φ > 0):
```
W  = q·(P_f − L(1+s_tp)) − f·N − f·q·L(1+s_tp) + φ·N·E[τ|down]
Lo = min(C, q·(U(1+s_sl) − P_f) + f·N + f·q·U(1+s_sl) − φ·N·E[τ|up])
```
**Derived:**
```
R_win  = C + W        "If U first: get back ~$R_win (at least $C+W_min)"
R_lose = C − Lo       "If L first: get back $R_lose"
Worst  = 0            "If price gaps past L: $0"
π      = Lo/(W + Lo)  // drawer only: "$Lo at risk to win $W = π¢ per $1"
EV     = P·W − (1−P)·Lo;  cost = −EV   "Fees + est. funding"
Builder revenue (expected) = bps·(N + P·q·exit_U + (1−P)·q·exit_L)
```

**Ticket copy (example A):**
> **33.6% chance** · Stake **$10** · If **$70** first: get back **~$21.79** (at least $21.27) · If **$58** first: get back **$3.58** · Worst case (price gaps past $58): $0 · Fees + est. funding ≈ $0.30 · Half settle within ~3 days; about 1 in 7 take over a week.
>
> First bet on SOL only: one-time network setup ≈ X SOL (not part of your stake; refundable: yes/no). *(X and refundability measured in Phase 0, T3.)*
> Withdrawing to your wallet costs $0.50 (Phoenix fee).

**Under the hood drawer (example A):** "1.52 SOL isolated position (9.4x). Target sells at $70; stop sells at $58, limit $56.31. Liquidation ≈ $56.83, and stays below $57.42 even if funding runs at 0.1%/day for 8 days. $6.42 at risk to win $11.79 = 35.3¢ per $1 of payout."

### 4.6 Order parameters (exact REST fields)

Route: `POST https://perp-api.phoenix.trade/v1/ix/place-isolated-market-order-enhanced`. All field names are in OpenAPI `PlaceIsolatedMarketOrderRequest`.

| Field | Long ("up first") | Short ("down first") |
|---|---|---|
| `authority` | user wallet | same |
| `symbol` | `"SOL"` | same |
| `side` | `"buy"` | `"sell"` |
| `numBaseLots` | lots | lots |
| `minBaseLotsToFill` | = lots (all or nothing) | same |
| `maxPriceInTicks` | ceil(P_in/tick) | floor(P_in/tick). Semantics for sells UNVERIFIED (Q6) |
| `transferAmount` | C·1e6 | same |
| `greaterTrigger` | TP `{side:"sell", orderKind:"ioc", triggerPriceInTicks:U_t, executionPriceInTicks: floor(U·0.995/tick)}` | SL `{side:"buy", orderKind:"ioc", triggerPriceInTicks:U_t, executionPriceInTicks: min(ceil(U·1.05/tick), floor(P_bk·0.999/tick))}` |
| `lessTrigger` | SL `{side:"sell", orderKind:"ioc", triggerPriceInTicks:L_t, executionPriceInTicks: max(floor(L·0.95/tick), ceil(P_bk·1.001/tick))}` | TP `{side:"buy", orderKind:"ioc", triggerPriceInTicks:L_t, executionPriceInTicks: ceil(L·1.005/tick)}` |
| `sizePercent` | `100` | same |
| `targetLeverage` | **omit (null)**. Otherwise collateral above that leverage returns to cross and destroys the D2 buffer | same |
| `skipTransferToParent` | omit on opens | same |
| `flightBuilderAuthority` | our builder authority | same |
| `feePayer` | user (MVP) | same |
| `pdaIndex` | 0 | same |
| `allowCrossAndIsolatedForAsset` | omit; semantics UNVERIFIED | same |

Notes:
- **SL execution limit is clamped at the bankruptcy price.** A flat 5% band reaches past bankruptcy: in example A, bankruptcy is ~$56.25 and 5% below $58 is $55.10, so a fill in between would lose more than C. The clamp gives $56.31 for A and $72.13 for B. What Phoenix does with a reduce-only IOC that would bankrupt an isolated account is UNVERIFIED (Q3).
- `orderKind`: `StopLossOrderKind` enum is `["ioc","limit"]`; `ConditionalTriggerRequest.orderKind` is a free string. Using `"ioc"` there is UNVERIFIED (Phase 0 T2).
- Both legs IOC: a resting limit TP could fail to fill if price reverses.
- Property tests: long SL execution ≥ P_bk; short SL execution ≤ P_bk; TP execution within 0.5% of the level.

### 4.7 Cash-out value and hold value

```
V    = isolated collateral now (after paid fees and settled funding)
       − unsettled funding owed (sign: longs pay when φ > 0)
       + sign·q·(VWAP_exit − P_fill) − f·q·VWAP_exit
Hold = P_live·R_win,rem + (1 − P_live)·R_lose,rem    // R_*,rem use remaining expected funding from the current mark
```
- Read collateral, position and funding from `traderState` / Rise `getTraderStateSnapshot`; VWAP_exit from an `l2Book` walk.
- Show **"Cash out now: $V"** and **"Expected if you hold: $Hold"** next to the live chance. No share-price ¢ on main screens.
- Test: at t0, V − Hold = expected remaining funding + E[exit fee + slippage at settlement] − (exit fee + slippage now), within 1¢.

### 4.8 Worked examples (SOL mark $62.03, σ 4.6%/day, φ 0.03%/day, φ_s 0.1%/day, f 8.5 bps, δ 1%, ε 0.3%)

**A. "SOL $70 before $58?", up first, stake $10**

| Step | Value |
|---|---|
| a, b | 12.85%, 6.50% |
| Chance | **33.6%** |
| Timing | mean 3.8 d (4.9 if up, 3.3 if down); median 2.8 d; H (90th pct) 8.3 d |
| D → N_liq / N_im | 0.1054 → $94.84 / $244.80 |
| Size | **1.52 SOL = 152 lots, N $94.29 at mark, 9.4x** |
| Liquidation at worst fill / after stressed funding | $56.83 / **$57.35 ≤ L\* $57.42 ✓** |
| Bankruptcy → SL execution limit | $56.25 → $56.31 |
| Fees open / close at target / close at stop | $0.080 / $0.090 / $0.075 |
| Est. funding (spot) win / stop | $0.14 / $0.09 |
| If $70 first | +$11.79 → **get back $21.79** (at least $21.27) |
| If $58 first | −$6.42 → **get back $3.58** |
| Gap | $0 |
| Fees + est. funding | **$0.30** (π 35.3¢ vs fair 33.6¢) |
| Builder revenue (expected) | **$0.094** |

**A, cash-out table** (fill at mark, 2 bps exit slippage, no funding accrued yet):

| Mark | Live chance | Cash out now | Expected if you hold |
|---|---|---|---|
| $59.00 | 8.3% | $5.22 | $5.16 |
| $60.00 | 16.7% | $6.74 | $6.65 |
| $62.03 | 33.6% | $9.82 | $9.70 |
| $66.00 | 66.7% | $15.85 | $15.74 |
| $69.50 | 95.8% | $21.16 | $21.14 |

Cash-out is slightly above hold because holding still costs funding and exit fees at the level.

**B. Same levels, "down first" (short):** chance 66.4%; 0.91 SOL, N $56.45, 5.6x; liquidation at worst fill $71.35, after stressed funding $70.85 ≥ U* $70.70 ✓; bankruptcy $72.21 → SL limit $72.13. If $58 first: get back **$13.62**; if $70 first: get back **$2.70**; fees + funding ≈ $0.05 (shorts currently receive funding). Shorts get lower leverage because the stop is farther away and maintenance is measured at the higher price.

**C. Correcting the idea doc ($73, $85/$67, $10):** idea-doc sizing liquidates at **$68.43** (open fee included), above the $67 stop. Correct sizing: 1.07 SOL, N $78.11, 7.8x, liquidation $65.24 ($66.23 after stressed funding ≤ L* $66.33). If $85 first: get back **$22.50**; if $67 first: **$3.29**. Pitch line: **"Stake $10 at 33% → get ~$22 back if right, ~$3 back if wrong."** Not "win $20".

### 4.9 Settlement states

Sources: `GET /v1/users/{user_pubkey}/positions` → `PositionSummary {status: open|closed, closeReason, netPnl, fees, fundingPayment, subaccountIndex, …}` with `PositionCloseReason` ∈ {closed, reversed, liquidated, adl, marketSettled, takeProfit, stopLoss} (OpenAPI); `/positions/{position_id}/events`; `traderState` (WS, V1 worker) or `GET /v1/trader/state/{authority_pubkey}`.

| State | Detection | User sees |
|---|---|---|
| `QUOTED` | quote issued (15 s TTL) | ticket |
| `PENDING` | signed tx submitted or signature posted | "Placing…" |
| `PENDING_UNKNOWN` | submit errored/timed out but the tx may have landed | "Checking your bet…"; reconcile with `getSignatureStatuses` + Memo for 90 s, then `OPEN` or `FAILED_OPEN` |
| `FAILED_OPEN` | tx error or blockhash expired without landing (an all-or-none IOC with no fill should revert the whole tx including the transfer; Phase 0 T4) | "Not placed. Nothing was charged." |
| `OPEN` | position in the isolated subaccount and both triggers present | live chance, tug-of-war, cash-out and hold values |
| `NEAR_TARGET` / `NEAR_STOP` | mark within 2% of a level | badge |
| `TRIGGER_STUCK` | mark beyond a level for > 60 s and position still open | "Target reached, tap to collect" (reduce-only close) |
| `LIQ_RISK` | live liquidation price (with accrued funding) within 0.5% of L* / U* | "Cash out recommended" + ops alert |
| `LONG_OPEN` | open longer than the 90th-percentile time H | "Still open after X days · funding so far $Y · Cash out or keep" |
| `WON` | `closeReason = takeProfit` | "Won · your $21.79 is in your Before balance · Withdraw" |
| `LOST_STOP` | `closeReason = stopLoss` | "Stopped at $58 · $3.58 returned to your Before balance" (+ fill price if slippage > 1%) |
| `LOST_LIQUIDATED` | `liquidated` | "Price gapped past your stop. You lost your $10 stake, nothing more." Ops alert; target count 0 |
| `CASHED_OUT` | `closed` with our close signature | "Cashed out $X" |
| `CLOSED_EXTERNALLY` | `closed` with another signature | "Closed outside Before" |
| `CLOSED_BY_EXCHANGE` | `adl`, `marketSettled`, or ToS §4.2 action | "Closed by exchange" + tx link |
| `MARKET_HALTED` | `marketStatus` ≠ active or `/v1/view/exchange/status` not active | grey card; bets wait |
| `ERROR_REVERSED` | `reversed` | ops alert |

**Where is my money?** Always answer it on the settled card: proceeds go to the Phoenix cross account (Before balance), not the wallet. Withdrawing costs $0.50 and may be queued.

### 4.10 Edge cases

- **Price moved during signing:** if the mark drifted > ε, rebuild and re-quote ("Chance changed to 31%. Confirm?").
- **Level crossed before the fill:** reject at build. If crossed after the fill, the trigger fires immediately; let it settle.
- **Existing Phoenix position in the same asset** (opened on Phoenix or Solflare, cross or isolated): detect via Phoenix positions; MVP blocks ("You already have a SOL position on Phoenix").
- **Insufficient Phoenix balance:** path A or B prepends a deposit from wallet USDC; path C asks for a one-time funding signature. If the wallet is short too: "You need $X USDC + ~Y SOL" with a "Swap SOL → USDC" link (§5.2 F5).
- **Second bet on the same asset:** block (D6); on `/b/{code}`, offer the same shape on another asset or "Watch".
- **Leftover triggers after settlement:** Phase 0 T5 checks that the bracket cancels both legs. Before reusing a subaccount, require empty triggers or prepend `/v1/ix/cancel-conditional-order`.
- **Idle collateral in a child account** after a TP/SL settlement: the next bet tx prepends `buildTransferCollateralChildToParent`; a "Collect" button does the same.
- **Partial liquidation:** `riskFactors.backstop = 20` and `maxLiquidationSizeBaseLots` suggest staged liquidation (UNVERIFIED, Q7); a `sizePercent:100` bracket would then cover a smaller position. Treat any liquidation event as `LOST_LIQUIDATED` + ops alert.
- **No SOL for fees/rent:** "You need ~X SOL for network costs" (X from Phase 0 T3).

---

## 5. Users, flows and support

### 5.1 Users

| Segment | Job | Why Before |
|---|---|---|
| P1: Polymarket/Kalshi short-crypto bettors outside US/UK/CA | "Bet my view on SOL with clear max loss and payout." | Any level, any asset, deep book, cash out any time, no window |
| P2: Solana holders new to perps | "Small, understandable bet on a coin I follow." | Prediction-market language, one signature, max loss fixed |
| P3: Crypto Twitter callers | "Prove my call; let friends follow." | Share page, take-same-bet link, `/proof` |
| P4: Wallets (Solflare) and partners | "A simple bet mode on markets we already route." | Embeddable bet mode + builder-fee share (V1+, UNVERIFIED path) |

Non-users: pro perp traders, US/CA/UK residents, under-18s. **Funding reality:** P1 holds USDC on Polygon; P2 often holds SOL but no USDC. Both need Solana USDC plus some SOL before the first bet (F5 funding helper; cross-chain deposits in V1).

### 5.2 Flows

**F0 Landing.** Server geo check (`x-vercel-ip-country`; VPN/proxy detection provider not chosen, UNVERIFIED). Restricted → **simulation mode**: full ticket with live quotes, a "Place simulated bet" button labelled "Simulation: no real order", a simulated My Bets card driven by live marks, and a link to `/proof`. Hero: "Which comes first?" with a live question card, a market grid and the real-bet strip (polled every 10 s). Footer: "Before is an independent interface. Orders execute on Phoenix." · Support link · Terms · Privacy. States: loading skeleton; empty feed "Be the first bet today" (never fake rows); Phoenix down → banner, Bet disabled.

**F1 Connect and attest.** Wallet-standard connect, Solflare first, then Phantom and Backpack; iOS shows "Open in Solflare/Phantom" browse deep links. Attestation sheet (unticked checkbox): 18+, not in a restricted region, no VPN, accept Before Terms + risk summary + Privacy, link to Phoenix Terms. The user signs a SIWS-style message; store `{wallet, msg, sig, ip_country, attest_version, at}`. Errors: rejected → "Not connected"; Solflare `-32002` → "Close the open wallet window".

**F2 Account setup.**
1. `GET /v1/view/trader/{pubkey}` (returns `uninitialized` when no account exists) and `GET /v1/invite/check/{wallet}` (`whitelisted`).
2. Not registered and whitelisted (or no gate) → **Flight onboarding** in the backend (`flight.buildOnboardTraderIx`, signed by our onboarding key and fee payer; the user does not sign). UI: "Setting up your betting balance (one time)…".
3. Flight allowance exhausted, Flight failing, or Phase 0 decided against it → **API onboarding**: `POST /v1/exchange/build-register-ixs {traderAuthority, txFeePayer}` → user signs → `POST /v1/exchange/send-register-ixs` (https://docs.phoenix.trade/sdk/register.md). One extra signature; ops alert.
4. `whitelisted:false` or gated → "Phoenix isn't accepting new accounts from this wallet right now" + support link. Cold/inactive trader states (reported field `viaColdActivation`, UNVERIFIED) → "Your Phoenix account needs activation" + support link.

**F3 Pick market.** SOL/ETH/BTC cards: mark, 24h change, sparkline; status not active → "Paused by exchange".

**F4 Set levels.** Mark-price chart with draggable TARGET and STOP-AT lines; header "NOW $62.03 · Hits $70.00 (+12.9%) before $58.00 (−6.5%)?". **Presets show live chance and get-back amounts from the quote engine** (never hard-coded ratios). Today's values, $10, up-first:

| Preset | Levels | Chance | Get back if right / wrong | Median settle |
|---|---|---|---|---|
| Coin flip | ±5% | 50% | $15.56 / $3.88 | ~22 h |
| 1 in 3 | +10% / −5% | 33% | $21.02 / $4.02 | ~1.7 d |
| 1 in 4 | +15% / −5% | 25% | $26.07 / $4.19 | ~2.3 d |
| Safer | +5% / −10% | 67% | $13.44 / $2.52 | ~1.7 d |
| Quick | ±4% | 50% | $15.05 / $4.35 | ~14 h |

No preset triggers the cost warning by default. Flip ⇄ toggles up-first/down-first. A line too close turns amber: "Too close for SOL: widen to ≥ X%". Unit test: preset copy is generated from computed outcomes.

**F5 Ticket.** `POST /api/quote` on change (debounced 150 ms) and every 5 s. Shows the §4.5 ticket copy, stake chips ($5 / $10 / $25 / $100, each "get back $X if right"), the first-bet setup line, the withdrawal-fee line and the collapsed "Under the hood" drawer. Validation: below minimum stake; above cap; overhead block; open bet on this asset (from Phoenix positions); wallet USDC + Before balance < stake → **"What you need: $X USDC + ~Y SOL"** with a "Swap SOL → USDC" link (Jupiter link; Phoenix also exposes `/v1/ix/swap`, semantics UNVERIFIED) and "Get USDC" help.

**F6 Place bet.** `POST /api/bets` → `{betId, txBase64}` (deposit if needed, isolated open, bracket, Memo). Phantom: `signAndSendTransaction`, then `POST /api/bets/{id}/submit {signature}`. Other wallets: `signTransaction`, then `POST /api/bets/{id}/submit {signedTx}` and the server sends. Success card: "Your bet is live: SOL $70 before $58", actual fill, recomputed numbers, Share, Track, Solscan. Errors: rejected → "No bet placed. Nothing was charged."; blockhash expired → one silent rebuild, then "Network busy"; simulation failed → mapped Phoenix error; drift > ε → re-quote modal; unknown → PENDING_UNKNOWN.

**F7 My Bets.** Tug-of-war bar from L to U with the mark dot ("62% of the way to $70"); live chance; cash-out and hold values; time open; funding so far; Solscan. Tabs Live / Settled. Empty: "No bets yet. Try a coin flip: SOL ±5%".

**F8 Cash out / auto-settle / collect.** Cash out: "Cash out now: get $11.40" → confirm → close tx (§7.3). Auto-settle: settled screen with result, "Your $X is in your Before balance", "Bet again with the same levels", Share. TRIGGER_STUCK: "Target reached, tap to collect".

**F9 Balance / withdraw.** Before balance = Phoenix cross account (subaccount 0). "Withdraw to wallet" via Rise `client.ixs.buildWithdrawIxs`; show the fee (0.50 USDC immediate, mainnet value from the research pass; re-check in Phase 0) and that withdrawals may be queued. Copy: "Keep your balance for the next bet to avoid the fee."

**F10 Share (P1).** `/b/{code}` with OG image (question, chance at entry, optional stake, truncated wallet, live status). Copy link, Post to X, Telegram.

**F11 A friend takes the bet (P1).** `/b/{code}`: geo check, "Was 34% when 7xKX…9fQ2 bet; now 36%". If neither level is crossed and guards pass: same absolute levels. If crossed: "This one's settled. Take the same shape from now: +12.9% / −6.5%?". If the friend already has a bet on that asset: "Take it on ETH/BTC" or "Watch". Then F1 → F2 → F6 with the ticket prefilled. In the demo, use a pre-onboarded friend wallet.

### 5.3 Vocabulary (perp term → Before term)

| Perp term | Before term |
|---|---|
| position | bet |
| long / short | "up first" / "down first" |
| take-profit | target |
| stop-loss | stop-at |
| isolated margin / collateral | stake |
| leftover margin after stop | safety buffer (returned) |
| liquidation | "price gapped past your stop" |
| close position | cash out |
| PnL | result / you got back |
| cross account | Before balance |
| funding | funding (explained in the drawer: "small hourly fee between up and down bets") |
| leverage, margin, perp | not shown outside the drawer |

### 5.4 Support

- MVP: a Telegram or Discord support link in the footer and on every error card; operator contact; FAQ covering max loss, where my money is, the withdrawal fee, regions, "what if the stop doesn't fill", and fees.
- V1: status page and an incident communication template.

---

## 6. Screens and features by release

| Screen / feature | MVP (Dec 8) | V1 (+2–4 weeks) | Later |
|---|---|---|---|
| Landing | hero card, market grid, polled real-bet strip, geo + simulation mode, footer | calibration page, `/stats` charts | localized copy |
| Market screen | mark chart (1m/5m/1h), draggable levels, live presets, flip, snapping, guards | bet bubbles, depth hint, more assets | "ask a question → bet" |
| Ticket | chance, stake chips, get-back amounts, worst case, cost, median settle time, setup and withdrawal lines, drawer, re-quote | stake caps from user limits | limit-entry bets (`place-isolated-limit-order-with-conditionals`) |
| Onboarding / funding | attestation, Flight or API onboarding, deposit in the bet tx (path A/B) or one-time funding tx (path C), "what you need" + swap link | sponsor fee payer, cross-chain deposits | embedded wallet |
| My Bets | live list, tug-of-war, cash out, collect, settled history, PENDING_UNKNOWN | analytics, CSV | — |
| Proof | `/proof`: every real bet with Solscan link and live state; canary bets labelled | `/stats` | — |
| Live feed | polled every 10 s, 10 s delay, truncated wallets, bucketed amounts | Realtime, hide-me toggle | — |
| Leaderboard | — | daily/weekly, eligibility ≥ 10 bets and ≥ $50, World ID badge | seasons (no prizes until legal review) |
| Mobile | responsive CSS; works in the Solflare in-app browser | deep links, PWA, Web Push | Solflare embed (partnership) |
| Share / Blink | `/b/{code}` + OG (P1) | Solana Actions | — |
| Alerts | in-app toasts | Web Push, Telegram, Solflare Notifications | — |
| Responsible gambling | max loss everywhere, $100 cap, $5 min, 18+ attestation | concurrent cap, loss/deposit limits, cool-off, self-exclusion, reality check | — |
| Concurrent same-asset bets | blocked | client-side flow with explicit `subaccountIndex` (if Phase 0 T8 passes) | — |
| Time-boxed bets ("by Friday") | — | design + Phoenix confirmation | keeper with delegated position authority |
| Support | link + FAQ | status page | — |

**Design coverage.** `design.pen` (currently empty) should hold one frame per MVP row: Landing (+ simulation banner), Market, Ticket (+ drawer), Onboarding/Funding, My Bets, Proof, Mobile 390 px, Share card 1200×630. Each needs empty, loading and error variants from §5.2.

---

## 7. Architecture

### 7.1 Stack

| Layer | Choice |
|---|---|
| Web | Next.js 16.5 (App Router) + React 19.3, Tailwind, Vercel |
| Wallets | `@solana/kit` 8.6 + `@solana/react` 8.6 / `@wallet-ui/react` 4.4 (wallet-standard); Mobile Wallet Adapter (`@solana-mobile/wallet-adapter-mobile` 3.0.1) on Android |
| iOS deep links | Solflare `https://solflare.com/ul/v1/browse/<url>?ref=<ref>`; Phantom `https://phantom.com/ul/browse/<url>?ref=<ref>` |
| Chart | TradingView `lightweight-charts`: mark OHLC candles + two price lines; drag via pointer overlay and `series.coordinateToPrice` |
| Phoenix | REST `https://perp-api.phoenix.trade` for order building; **`@ellipsis-labs/rise@0.13.0` pinned exactly** for deposit/withdraw/sweep/onboarding builders, tick math and the path-B fallback; WS `wss://perp-api.phoenix.trade/v1/ws` (V1 worker) |
| Backend | Next.js route handlers + a 1-minute cron hitting `/api/cron/reconcile` (Vercel Cron frequency depends on plan, UNVERIFIED; fallback an external scheduler). V1: worker on Railway/Fly |
| DB | Postgres (Supabase) with Drizzle |
| RPC | Helius Developer plan (free during the hackathon) primary; OrbitFlare free tier as read fallback |
| Analytics | own `events` table in Postgres (no third-party cost) |
| Monitoring | Sentry, uptime check, ops Telegram channel |

**Rise runtime.** npm declares `engines: { bun: '>=1.4.4' }`, but the 0.13.0 CHANGELOG refers to "the default Node/browser entry" and a React Native entry, which suggests Node and browsers are supported. Phase 0 T9 imports it in Node 22 anyway; if that fails, server routes that need Rise run under Bun and the web client never imports Rise.

### 7.2 Components (MVP)

```
Browser (Next.js) ──quote/build/submit──▶ API (Vercel route handlers) ──▶ Phoenix REST /v1/ix/* (builders)
   │  wallet sign / signAndSend               │                          Phoenix REST views, candles, positions
   │                                          ├──▶ Helius RPC (simulate, send, confirm, priority fee, ALT)
   │◀── polling /api/me/bets, /api/feed ◀──── Postgres ◀── reconcile-on-read + 1-min cron
   └── Phoenix REST mark/candles (via our cached API; direct WS only if CORS allows, UNVERIFIED)
```

Repo (pnpm monorepo): `apps/web`; `packages/core` (pure TS math, zero dependencies, golden tests, `reference/bet.py`); `packages/phoenix` (typed REST client + tx composer); `packages/db`; `scripts/` (ALT creation, spike, canary bets, fee claim). V1 adds `apps/worker`.

### 7.3 Transaction composition

**Bet transaction** (v0 message, our ALT, user = fee payer and sole signer):
1. `ComputeBudget.setComputeUnitLimit(350_000)` (draft observation ~277k CU; re-measure in T1).
2. `ComputeBudget.setComputeUnitPrice(µ)` from Helius `getPriorityFeeEstimate` (`priorityLevel:"Medium"`).
3. *(If an isolated child holds idle collateral)* `client.ixs.buildTransferCollateralChildToParent({authority, traderPdaIndex:0, childSubaccountIndex})`.
4. *(If free cross collateral < C)* `client.ixs.buildDepositIxs({authority, traderPdaIndex:0, traderSubaccountIndex:0, amount})` (ATA create, Ember wrap, `DepositFunds`), amount = C − free collateral, rounded up to the cent.
5. **Path A:** instructions from `POST /v1/ix/place-isolated-market-order-enhanced` with the §4.6 fields (child register/sync/realloc, collateral transfer, market order, position bracket, all Flight-wrapped).
   **Path B (fallback):** Rise `buildPlaceMarketOrderFlow({authority, symbol, side, numBaseLots, marginType: MarginType.Isolated, transferAmount, subaccountIndex, priceInTicksLimit, minBaseLotsToFill})` — its params have **no** `flightBuilderAuthority` (checked in the 0.13.0 `.d.ts`), so wrap each Phoenix instruction with Rise `wrapInstructionWithFlight`. For the bracket, use REST `POST /v1/ix/place-position-conditional-order` (request has `flightBuilderAuthority`, `traderSubaccountIndex`, `isIsolated`, `greaterTrigger`, `lessTrigger`, `sizePercent`) or Rise `buildCreateConditionalOrdersAccount` + `buildPlacePositionConditionalOrder` wrapped with Flight. Whether the REST conditional builder accepts a position that does not exist yet at build time is UNVERIFIED. The conditional-orders account needs a creation instruction and rent (https://docs.phoenix.trade/sdk/orders.md); include it in the size and cost budget.
   **Path C:** a separate one-time funding tx (step 4 alone) before the first bet.
6. `Memo("before:v1:<betId>")` (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`). Never append accounts to Phoenix or Flight instructions.

Then compile v0 with `compressTransactionMessageUsingAddressLookupTables` against our ALT, simulate (`sigVerify:false, replaceRecentBlockhash:true`) and return base64.

**Size budget.** A comparable mainnet tx (deposit + isolated open + bracket, Flight, ALT, 2 signers) was 925 bytes (research pass; re-measure the 1-signer case in T1). Without an ALT it would be ~1,450 bytes and would not fit in 1,232. Budget ≤ 1,100 bytes, leaving room for Phantom Lighthouse instructions (only relevant when Phantom sends; https://docs.phantom.com/developer-powertools/lighthouse.md). Over budget → drop step 3. No v1 transactions in MVP.

**Our ALT** (`scripts/create-alt.ts`): collect all non-user keys from sample SOL/ETH/BTC instruction sets: Phoenix `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih`, Ember `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy`, Flight `F1ightu9cujFYo34k9CabifLrJT8qzfDVM2Q7BqhJn2W`, global config `2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ`, log authority `GdxfTLSsdSY37G6fZoYtdGDSfgFnbT2EmRpuePZxWShS`, USDC mint, Phoenix USDC `PhUsd11YkbjSaWjFncfAAmatntsjx3MgDR9B6g1ks3A`, Token/ATA/System/ComputeBudget/Memo programs, market and orderbook accounts, our builder-state PDA. Create, extend, wait one slot. (These addresses come from the research pass; the script must derive them from Rise/REST output rather than hard-code them.)

**Cash-out transaction:**
1. ComputeBudget instructions.
2. `/v1/ix/cancel-conditional-order {authority, traderPdaIndex:0, symbol, conditionalOrderIndex, executionDirection, isIsolated:true, traderSubaccountIndex}` for each remaining trigger (from trader state).
3. `/v1/ix/place-isolated-market-order {side: opposite, numBaseLots: q, isReduceOnly: true, transferAmount: 0, maxPriceInTicks: from the l2Book walk ± 0.5%, minBaseLotsToFill: q, flightBuilderAuthority}`. The server-built isolated routes "append `TransferCollateralChildToParent` by default" (https://docs.phoenix.trade/sdk/accounts.md), so **no separate sweep**.
4. Memo `before:v1:<betId>:close`.

All in one atomic tx: if the close fails, the cancels revert too. If the quoted value is no longer reachable, re-quote. Whether the REST reduce-only route targets the right isolated subaccount is UNVERIFIED (T6); fallback: Rise `buildPlaceMarketOrderFlow({marginType: MarginType.Isolated, subaccountIndex, isReduceOnly: true, priceInTicksLimit, minBaseLotsToFill})` + `wrapInstructionWithFlight`.

**Submit path.** Phantom: `signAndSendTransaction` → client posts the signature. Others: `signTransaction` → server `sendTransaction(skipPreflight:false, maxRetries:0)`, rebroadcast every 2 s until confirmed or the blockhash expires. Confirm at `confirmed`; read positions to fill `subaccount_index`, `entry_price`, `q`. Cron reconciles any PENDING bet by signature and Memo.

**V1 Helius Sender:** `https://beta.helius-rpc.com/fast?api-key=…` (the only Sender host in https://www.helius.dev/docs/sending-transactions/sender.md as of 2026-12-06). Requires a tip instruction: minimum 0.001 SOL (Sender Max) or 0.000005 SOL with `swqos_only=true`. Add the tip to per-bet network cost.

### 7.4 Our API

| Route | Purpose |
|---|---|
| `GET /api/geo` | country + allowed flag |
| `POST /api/attest` | store signed attestation (+ sanctions screen, P1) |
| `POST /api/onboard` | Flight onboarding, or returns the API-onboarding tx |
| `GET /api/markets`, `/api/markets/:s/candles` | cached Phoenix params (60 s), candles (5 s) |
| `POST /api/quote` | `{symbol, direction, upper, lower, stake}` → full §4 output + `quoteId` (TTL 15 s). Also used by simulation mode |
| `POST /api/bets` | `{quoteId, wallet}` → re-quote, guards, §4.4 checks, compose, simulate → `{betId, tx}` |
| `POST /api/bets/:id/submit` | `{signedTx}` or `{signature}` → send/confirm, record |
| `POST /api/bets/:id/close` | cash-out / collect tx |
| `GET /api/me/bets`, `/api/me/balance` | reconcile on read |
| `POST /api/withdraw` | withdraw tx |
| `GET /api/feed`, `/api/proof`, `/api/stats` | public |
| `GET /api/cron/reconcile` | 1-minute reconciliation (secret-protected) |
| `POST /api/events` | analytics events |
| `GET /b/:code`, `GET /api/og/:code` | share page, OG image (P1) |
| V1: `/actions.json`, `/api/actions/bet/:code` | Solana Actions (§7.7) |

Rule: the server never trusts client numbers. Every build recomputes from Phoenix data, and every build or submit endpoint enforces geo and attestation.

### 7.5 Data model (Postgres)

```
users(wallet pk, created_at, attested_at, attest_version, attest_sig, ip_country,
      hide_from_feed bool, world_id_nullifier unique null, rg_limits jsonb, self_excluded_until, sanctions_checked_at)
trader_accounts(wallet pk→users, registered_via enum(flight|api|preexisting), onboard_sig, rent_paid_lamports, at)
markets(symbol pk, tick_usd, lot_size, max_lev, maint_factor, taker_fee, tier1_max_lots, oi_cap_lots,
        isolated_only, status, sigma_day, funding_day, funding_7d_max, updated_at)
quotes(id pk, wallet, symbol, direction, upper_ticks, lower_ticks, stake_native, mark, p, lots, notional,
       r_win, r_win_min, r_lose, cost, liq_est, liq_stress, sl_exec_ticks, params jsonb, expires_at)
bets(id uuid pk, code unique, wallet, symbol, direction enum(up_first|down_first), upper_ticks, lower_ticks,
     stake_native, lots, entry_price, notional, p_entry, quote_id, open_sig, submit_mode enum(server|wallet),
     subaccount_index, phoenix_position_id, status enum(§4.9), close_reason, close_sig, returned_native,
     net_pnl, fees, funding, builder_fee_est, setup_rent_lamports, is_canary bool, opened_at, settled_at)
bet_events(id, bet_id, type, payload jsonb, sig, at)
shares(code pk, bet_id, wallet, created_at, opens int, takes int)
events(id, wallet null, session, name, props jsonb, at)          // analytics (§12)
alerts_sent(bet_id, kind, at, unique(bet_id,kind))
builder_fees(day pk, direct_usdc, pending_usdc, claimed_sig)
ops_incidents(id, kind, bet_id null, detail jsonb, at)
```

### 7.6 Background jobs

MVP (cron + reconcile on read):
1. **Market cache** on read with 60 s TTL; σ and 7-day funding max refreshed when older than 15 min.
2. **Settlement:** for wallets with OPEN/PENDING bets, read `/v1/users/{pubkey}/positions` and map to §4.9; dedupe on (bet_id, close_sig).
3. **Watchdog:** on each run, compute NEAR_*, TRIGGER_STUCK (store first-seen time), LIQ_RISK, LONG_OPEN.
4. **Ops:** fee-payer SOL balance alert (< 0.5 SOL); daily builder-fee summary.

V1 worker: WS `traderState` per active bettor, `marketStatsV2` alerts, Helius webhook reconciliation (does the builder-state PDA appear in every Flight proxy instruction? UNVERIFIED), weekly claim of pending T+1 fees (via the Flight dashboard or `client.ixs.buildAcceptEscrowRequest`; builder fees from conditional orders are paid as pending T+1 per https://docs.phoenix.trade/builder-codes.md).

### 7.7 Solana Actions (V1)

- `actions.json`: `{"rules":[{"pathPattern":"/b/*","apiPath":"/api/actions/bet/*"}]}` with `ACTIONS_CORS_HEADERS`.
- GET → `ActionGetResponse` with live chance and `links.actions` for $5 / $10 / $25 and a custom amount.
- First-time wallets: chain a spec-defined **sign-message action** (`type: "message"` with a `links.next` callback) for the attestation (https://github.com/solana-developers/solana-actions, `packages/actions-spec`).
- POST `{account}`: geo check (best effort; blink clients may proxy requests, so the user's IP may be hidden, UNVERIFIED); Flight-onboard if needed; build the unsigned bet tx; return `links.next` to record `{account, signature}`; Memo reconciliation catches anything missed.
- v0 only; do not use `createPostResponse({actionIdentity})` on Phoenix instructions. Chain ID `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`.

### 7.8 Security

| Key | Holds | Protection |
|---|---|---|
| Builder authority | builder fees (as Phoenix collateral) | cold wallet; claims and withdrawals only |
| Onboarding signer | onboarding allowance | env secret on the server only (KMS in V1); rate-limited per IP and wallet |
| Fee payer (onboarding rent) | ≤ 2 SOL hot | balance alert; compromise costs SOL only |
| V2 keeper (delegated position authority) | can trade, not withdraw | KMS/HSM; reduce-only code path; per-user opt-in |

- No custody: no user keys or funds.
- CSP and SRI on pages; CORS only on Action routes.
- Rate limits on `/api/quote`, `/api/bets`, `/api/onboard`.
- Simulate before returning any tx. The client checks that every program ID is in {ComputeBudget, Phoenix, Flight, Ember, Token, ATA, System, Memo} before signing.
- Dependencies pinned (Rise exactly 0.13.0).

---

## 8. Roadmap detail

### 8.1 Phase 0: accounts and mainnet spike (Dec 6 → Dec 7 00:00 UTC). Gate for everything.

**Setup, in this order:**
1. Fresh builder wallet. If Flight registration requires an existing Phoenix trader account (the docs say registration "ties your wallet … to a Phoenix trader account where Flight fees accrue" but do not state a prerequisite, UNVERIFIED), onboard it first via API onboarding with `pdaIndex 0`.
2. Register at https://flight.phoenix.trade, fee 5 bps. Set the onboarding key (dashboard or `flight.buildSetOnboarderSignerIx`). **Write down the remaining onboarding allowance** — it decides whether 15–30 friends' bets are feasible.
3. Claim Helius Developer and OrbitFlare; post the §11.4 questions in Phoenix Discord.

**Tests** (`scripts/spike-bet.ts`, Node 22; Bun fallback), test wallets per §8.5:

| Test | What | Record |
|---|---|---|
| **T1 one-signature from zero** | A **freshly onboarded wallet with Phoenix balance 0** and only wallet USDC: deposit + isolated open + bracket + Memo in **one** 1-signer tx via REST (path A) | Does the REST builder accept it? tx bytes, CU. If not, try path B; if B fails too, adopt path C |
| T2 bracket | `greaterTrigger`/`lessTrigger` with `orderKind:"ioc"`, $5, ±0.6% | accepted? trigger rows in trader state |
| T3 costs | rent for cross account, isolated child, conditional-orders account, ATA; who paid; can they be closed and refunded? priority fee | lamports per account; refundability → ticket setup line |
| T4 no-fill | an open whose IOC can't fill (tight `maxPriceInTicks`) | does the whole tx revert, including the transfer? |
| T5 settle | let T2 settle | `closeReason`, other leg gone (one-cancels-other)? collateral swept and how fast? builder fee direct or pending |
| T6 cash out | open a second bet, cash out via cancel + reduce-only close | correct subaccount hit? sweep happened? |
| T7 margin | after the fill, isolated collateral = `transferAmount` − open fee (no `targetLeverage` sweep); compare `estimatedLiquidationPriceUsd` vs §4.4 at actual fill | numbers |
| T8 concurrency | second concurrent SOL bet via REST (expect merge) and via Rise flow with explicit `subaccountIndex` | merge or separate? |
| T9 runtime | `import '@ellipsis-labs/rise'` in Node 22; `/v1/candles` params; CORS on REST/WS from a browser | works? |

**Acceptance:** 2 Explorer links (auto-settled, cashed out) and a README findings table that resolves T1–T9. Path A/B/C chosen; copy for "one signature" set accordingly.

### 8.2 Phase 1: core math + quote API (Dec 7 00:00–06:00)

- [ ] **First:** commit `packages/core/reference/bet.py` (Appendix A). Then port to TS: `probability`, `hittingTimes` (mean, conditional, median, quantile), `sizeLong/sizeShort`, `outcomes`, `liqPrice`, `bankruptcy`, `slExecution`, `cashOut`, `holdValue`, `snap`, `guards`.
- [ ] Golden tests vs `bet.py` for A, B, C, the cash-out table, the presets and the symmetric table (1¢ tolerance).
- [ ] Property tests: at the worst allowed fill P_liq,H ≤ L* (long) / ≥ U* (short); a test that **fails if the liquidation check uses P0 instead of P_in**; Lo ≤ C; SL execution beyond bankruptcy never allowed; P ∈ (0,1) and monotonic; lots ≥ 20.
- [ ] `/api/markets`, `/api/quote`; canary allow-list.

### 8.3 Phases 2–5

- **Phase 2 (Dec 7 06:00–16:00):** app shell, connect, attestation, `/api/geo`, `/api/onboard`, market screen, ticket, `/api/bets` → sign → `/submit` → success card. Acceptance: §2 step 5.
- **Phase 3 (Dec 7 16:00–Dec 8 00:00):** reconcile-on-read + cron, state mapping, My Bets, cash out/collect, PENDING_UNKNOWN. Acceptance: canary WON, LOST_STOP and CASHED_OUT display correctly, net amounts within 1¢ of Phoenix `netPnl`.
- **Phase 4 (Dec 8 00:00–12:00):** `/proof`, then P1 list in §2 step 9; friends' bets.
- **Phase 5 (Dec 8 12:00–18:00):** README, video, submit by 18:00; edit until 21:00.

### 8.4 Testing strategy

| Level | What | When |
|---|---|---|
| Unit | `packages/core` golden + property tests | every push |
| Contract | Phoenix REST builders with a funded test wallet, then mainnet `simulateTransaction` (sigVerify false); no funds move | nightly (V1) |
| LiteSVM | only if Phoenix SBF artifacts are public (UNVERIFIED) | V1 |
| Devnet | beta program `phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf` reported; public devnet API UNVERIFIED | ask Phoenix |
| Mainnet canary | $2–5 bets, ±0.6–1%, up/down × win/stop/cash-out × SOL/ETH/BTC (18 cells) | before every release |
| E2E UI | Playwright with mocked wallet; manual Solflare/Phantom/Backpack desktop + mobile | before submission |

### 8.5 Test-funds budget

| Item | Amount |
|---|---|
| Phase 0 spike (2–3 wallets) | $60 USDC + 0.5 SOL |
| Canary matrix and seed bets (≈ 25 × $2–5) | ~$100 USDC |
| Rent and fees (incl. Flight onboarding rent paid by Before, ~0.038 SOL per user, inferred) | ~1.5 SOL |
| Friends' bets, if Before funds them (15–30 × $5–10) | up to $300 USDC |
| **Total** | **~$300–460 USDC + 2 SOL** |

Decide who funds friends' bets (open question Q-T2). If Before funds them, disclose it in the README so it does not look like incentivized usage.

### 8.6 V1 launch track (after judging, ~3–4 weeks)

| Week | Tasks | Acceptance |
|---|---|---|
| 1 | Phoenix answers applied; concurrent same-asset bets via explicit `subaccountIndex` (path B) if T8 passed; sponsor fee payer (user signs first, server co-signs; Helius Sender with tip); more assets; worker with WS | 3 concurrent SOL bets settle independently |
| 1–2 | Responsible gambling (concurrent cap, loss/deposit limits, cool-off, self-exclusion, reality check); Terms/Privacy reviewed by counsel; VPN/IP-intel provider chosen; wallet sanctions screening | limits enforced in `/api/bets` |
| 2 | Alerts (Web Push `web-push` 4.0.0, Telegram `grammy` 1.48.0, Solflare Notifications); Actions; Helius webhook reconciliation | alert within 10 s of a level approach |
| 3 | Leaderboard + World ID; calibration page; funnel dashboards; Sentry | one human, one leaderboard entry |
| 3–4 | Security review of the composer; load test (100 quotes/s); runbooks; status page | launch checklist green |

**Launch checklist**
- [ ] Phoenix confirmations in writing: onboarding allowance, builder terms, trigger failure semantics, subaccounts, partial liquidation.
- [ ] Geo + VPN blocking (provider chosen) on web and Action routes; attestation stored; sanctions screening live.
- [ ] Terms, Privacy, risk disclosure reviewed by counsel; "independent interface" text present.
- [ ] Liquidations = 0 across the last 100 canary bets; TRIGGER_STUCK and LIQ_RISK handled.
- [ ] Keys in KMS; fee-payer alerts; rate limits; Sentry; status page.
- [ ] Runbooks: fee claim (T+1), Phoenix down, RPC down, mis-sized bet.
- [ ] RG features live; no bonuses or prizes; notification quiet hours.

---

## 9. Hackathon submission plan

**Facts from the hackathon page** (https://hackathons.solana.com/hackathons/perps-and-prediction-markets): submissions close Tue 8 Dec 4:00pm ET (21:00 UTC); judging through Dec 15. Main track $50,000 for 6 places ($9,900 / $9,000 / $8,500 / $8,000 / $7,500 / $7,100), awarded by the Solana Foundation. World, Phoenix and Solflare are "Judging the main track" (no separate prizes). The pm-AMM bounty ($1,000) does not fit Before. Helius and OrbitFlare give free RPC. Requirements: "at least one link: GitHub, live demo, or video"; teammates can be invited; if building on an existing project, describe what was added; work must be built during the hackathon; "Open-source components are fine if you say so". The core question: "could this be a real product that people will actually use?" Judges look for a real user and problem, a working end-to-end demo, a reason to be on Solana, and execution quality. **No numeric scoring scale or video length limits are published**; the 3-minute pitch and 5-minute technical video below are self-imposed.

**What to submit:** GitHub repo; live mainnet URL; **`/proof` link first**; 3-minute pitch video; technical video (P2); Explorer links; README.

**README must include:** essence (§1); math (§4) with the corrected sizing; architecture; Explorer links; Phase 0 findings; honest limits (setup rent, withdrawal fee, gap risk, one bet per asset, settlement times); "built during the hackathon: all code; pre-existing: idea doc, design files"; open-source components (Rise, kit, lightweight-charts, Next.js, …); Helius/OrbitFlare credit; who funded friends' bets; why US/UK/CA judges see simulation mode.

**Criteria mapping**

| Criterion | Evidence |
|---|---|
| Real user and problem | Short-window up/down bettors: fixed windows, few assets. Before: any level, any asset, known max loss, cash out any time |
| Working end-to-end demo | Live mainnet bets on `/proof`, settled and cashed-out examples, simulation mode for restricted judges |
| Why Solana | On-chain CLOB (Phoenix), one ~1 KB tx with an ALT, sub-cent fees, wallet-native signing, share links |
| Execution quality | Corrected sizing (liquidation beyond the stop at worst fill and stressed funding), net get-back amounts, one signature, compliance gating |

**Partner angles**
- **Phoenix:** new audience and builder-fee volume; uses isolated margin, bracket conditionals and Flight exactly as designed; share SDK feedback from Phase 0.
- **Solflare:** Solflare Perps is "powered by Phoenix Trade" (https://www.solflare.com/perps/trade/?page=2), so a bet mode fits rails they already route. Solflare-first connect; works in their in-app browser.
- **World:** consumer product understood in seconds; WLD perp available; World ID badge is V1. World discourages chance-based mini apps (https://docs.world.org/mini-apps/guidelines/app-guidelines.md), so do not claim a mini app.

**3-minute video** (re-quote numbers at recording time; record from an eligible jurisdiction; settled examples come from canary bets, labelled as such)

| Time | Visual | Voice-over |
|---|---|---|
| 0:00–0:15 | A 5-minute up/down card with a timer cuts to Before's question card | "Short crypto bets are the hottest prediction market, but they're fixed windows on a few coins." |
| 0:15–0:35 | Price path, two lines, P = (P0−L)/(U−L) | "A perp position with a target and a stop *is* a prediction market. The chance is just the distance to the two prices, and Phoenix already has the liquidity." |
| 0:35–1:00 | Connect Solflare → attest → setup | "First time: connect and confirm. No trading words." |
| 1:00–1:40 | Drag target to $70, stop to $58. Ticket: "34% · Stake $10 · $70 first: get back ~$21.79 · $58 first: get back $3.58 · worst case $0". One signature, Solscan | "Will SOL hit $70 before $58? One signature opens an isolated Phoenix position with both exits attached. I can't lose more than my stake." |
| 1:40–2:00 | Under-the-hood drawer, Explorer: Phoenix order, bracket, Flight wrap | "It's a real Phoenix order with a builder fee: that's the business. No pool, and no resolution oracle: Phoenix's mark price settles it." |
| 2:00–2:25 | My Bets tug-of-war, cash out; a settled "Won" bet | "Track it live, cash out any time, or let price settle it." |
| 2:25–2:45 | Share page → a pre-onboarded friend's phone takes the bet in Solflare → appears on `/proof` | "Share any bet; friends take it in a few taps. Every row here is a real mainnet bet." |
| 2:45–3:00 | `/proof`, logos | "Next: bet mode inside wallets, verified-human leaderboards, time-boxed bets. Before: bet on what happens first." |

**Show live:** quote updating while dragging; one real bet; one cash out; `/proof`; simulation mode.

---

## 10. Business model

**Revenue:** Flight builder fee 5 bps per side. Cash-outs and market closes pay directly; TP/SL (conditional) fills are pending T+1 and must be claimed (https://docs.phoenix.trade/builder-codes.md). Expected revenue per bet: **$0.094** for example A (9.4x), **$0.056** for example B (5.6x). With an average leverage of 6–10x, revenue ≈ **0.6–1.0% of stake per bet** (≈ 0.8% at 8x). Before carries no market risk.

| Scenario | Weekly bettors | Bets / month each | Avg stake | Monthly stake | Builder revenue / month (0.6–1.0%) |
|---|---|---|---|---|---|
| Per bet (example A) | — | 1 | $10 | $10 | $0.094 |
| Early | 2,000 | 12 | $25 | $600k | **$3.6k–6.0k** |
| Growth | 20,000 | 15 | $30 | $9M | **$54k–90k** |

**Costs:**
- Flight onboarding rent paid by Before ≈ 0.038 SOL per new user (inferred from a 5,360-byte account; measure in T3) ≈ $2.36 at $62 → recovered after ~25 bets at $0.094. Lever: API onboarding (user pays rent).
- RPC ≈ $49/month after the free period; hosting ≈ $50/month (draft estimates, not re-checked).

**Later:** wallet embeds with builder-fee share.

---

## 11. Risks, compliance and open questions

### 11.1 Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Sizing error → liquidation instead of stop | full stake lost | §4.4 at worst fill + stressed funding; enhanced estimate shifted to worst fill; post-fill check; canary metric liquidations = 0 |
| Funding spikes (cap 0.21%/h ≈ 5%/day on SOL) | buffer eroded, liquidation moves above stop | φ_s ≥ 0.1%/day over the 90th-percentile horizon; LIQ_RISK and LONG_OPEN states with "Cash out recommended"; V2 keeper for opt-in auto-close |
| SL IOC can't fill in a fast move | liquidation | SL band to bankruptcy, δ buffer, majors only, watchdog; loss still capped at C |
| SL fill beyond bankruptcy | loss > C | SL execution limit clamped at P_bk (§4.6); Q3 |
| TP triggers but doesn't fill | win not realized | 0.5% TP band; "Tap to collect" |
| One-signature path fails (T1) | headline claim weakens | paths B/C; honest copy |
| Bracket not one-cancels-other / leftover triggers | stray order | T5; cancel in the close tx; check before reuse |
| Same-asset bets merge | wrong payouts | MVP block via Phoenix positions; V1 explicit subaccounts |
| Onboarding allowance runs out / gated | no new users | record allowance; API-onboarding fallback; ask Phoenix |
| Hidden user costs (rent, withdrawal fee) | trust damage | measured in T3; shown on ticket; README |
| Rise runtime | build blocked | REST-first; Node import test; Bun fallback |
| Phoenix API changes / rate limits | outage | cache, backoff, read-only banner |
| Tx > 1,232 bytes | bet fails | own ALT; drop sweep step; path C |
| Over-scoped MVP | no demo | P0/P1/P2 cut line, time-boxes, no worker |
| Judges in restricted regions | can't try the demo | simulation mode + `/proof` |
| Blinks don't render | weak viral loop | share page (D11) |

### 11.2 Compliance

- Phoenix ToS (https://www.phoenix.trade/terms-of-service): §2.2 restricted persons include US, Canada, UK and sanctioned territories (Cuba, Iran, North Korea, Syria, Russia, Belarus, Crimea and occupied regions of Ukraine; list not exhaustive, §2.4); §2.3 bans VPN, proxy and Tor; §2.1 requires 18+; §2.8 restricted persons get read-only information only; §1.4 restrictions apply solely to Phoenix's own interface; §4.2 Phoenix may close or liquidate positions.
- **Product rules:** geo + attestation on every build/submit endpoint; no "use a VPN" hints; marketing never targets restricted regions; simulation mode never builds a transaction.
- **MVP compliance tasks (P1):** one-page Terms, risk disclosure and Privacy notice (drafts, labelled pre-counsel) covering the wallet/IP/signature data we store; log `attest_version`. VPN/IP-intelligence provider and cost: not chosen, UNVERIFIED. Wallet sanctions screening (e.g. Chainalysis' free sanctions API; Solana support UNVERIFIED) at `/api/attest` and `/api/bets`.
- **Gambling/derivatives framing:** "bet" and "chance" on leveraged perps may fall under gambling or retail-derivatives rules in target countries. Counsel review before public launch. Until then: no prizes, bonuses or deposit matches.
- **Feed privacy:** truncated wallets, bucketed amounts, 10 s delay, opt-out.

### 11.3 Team and project questions

- **Q-T1:** Who is on the team, and who owns which phase? (Plan assumes one builder.)
- **Q-T2:** Who funds friends' bets and the ~$300–460 USDC + 2 SOL test budget?
- **Q-T3:** Which support channel (Telegram or Discord) and which operator contact go in the footer?

### 11.4 Questions for Phoenix (post on Day 0)

1. Is API onboarding open to any integrator while the exchange is gated? How large is the default Flight onboarding allowance, and can it be raised for a consumer launch?
2. Can `place-isolated-market-order[-enhanced]` build deposit-free when the cross balance is 0 and a deposit precedes it in the same tx, or does it check balance at build time?
3. When an IOC TP/SL trigger can't fill within its execution price: re-arm, cancel, or leave the position? What happens to a reduce-only IOC whose fill would bankrupt an isolated account? Who executes triggers and with what latency? Is the trigger condition ≥ or >?
4. Does the `greaterTrigger`+`lessTrigger`+`sizePercent:100` bracket cancel both legs on fill **and on liquidation**? Does the REST position-conditional builder accept a position that doesn't exist yet at build time?
5. Rent for the isolated child and conditional-orders accounts: amounts, payer, closable/refundable?
6. Units: `transferAmount` native (1e6?), `maxPriceInTicks` semantics for sells, valid `orderKind` strings in `ConditionalTriggerRequest`, `allowCrossAndIsolatedForAsset` meaning.
7. Liquidation for isolated accounts: fee, remaining collateral, partial vs backstop stages (`riskFactors.backstop`, `maxLiquidationSizeBaseLots`), and what happens to a 100% bracket after a partial liquidation.
8. Builder fee: max bps; changing it after registration (`buildUpdateFeeIx`); what `feeBpsOverride` does; builder terms; does registration require an existing trader account?
9. Delegation for timed expiry: may a Before keeper set as position authority (request field `positionAuthority`, `DelegateTrader`) close positions at a deadline? Any rule against apps holding delegated authority?
10. Is there an official ALT for builders? Who controls fee payer `H9xURRqqPLc7QNaRZPC4onpKbUdpXexEPcxkCQxFsYr7` and table `BnouXqk6UVhXXESoMY6UxHXrSzXYaqP7xokguFaCfJXu`?
11. Devnet/beta API? Public SBF artifacts for LiteSVM?
12. Published list of restricted jurisdictions and requirements for third-party front ends? CORS limits on browser use of REST and WS?
13. Official mark-price formula and documentation URL?
14. Is the withdrawal fee still 0.50 USDC immediate, and how does queued withdrawal work?

**Time-boxed expiry (V2) design, pending Q9:** user opts in; delegate position authority to a Before keeper; keeper sends only reduce-only closes at the deadline; user can revoke any time; disclosure "Before can close (not withdraw) your bets at expiry".

---

## 12. Metrics and analytics

**Events (MVP, own `events` table):** `visit`, `geo_result`, `sim_quote`, `sim_bet`, `connect`, `attest_signed`, `onboard_start`, `onboard_done` (via flight|api), `funding_needed`, `swap_link_clicked`, `quote`, `bet_build`, `bet_signed`, `bet_confirmed`, `bet_failed` (reason), `cashout`, `settled` (state), `withdraw`, `share_created`, `share_opened`, `share_taken`, `support_clicked`.

**Funnel:** visit → connect → attest → onboard → quote → signed → confirmed → settled.

**Submission targets (shown on `/proof` and `/stats`):**

| Metric | Target by Dec 8 18:00 UTC |
|---|---|
| Distinct wallets with a confirmed bet (excluding canary) | ≥ 10 (stretch 25) |
| Real bets (excluding canary) | ≥ 20 |
| Settled bets (WON + LOST_STOP + CASHED_OUT, incl. canary, labelled) | ≥ 10 |
| Liquidations | **0** |
| Median time from first visit to confirmed bet (new wallet) | ≤ 90 s |
| Notional volume and builder fees | reported, no target |

---

## Appendix A: reference algorithm (`packages/core/reference/bet.py`)

The examples in §4 come from this code (Python 3, standard library only). Commit it before writing any TS test.

```python
import math
TAKER=0.00035; BUILDER=0.0005; F=TAKER+BUILDER
DELTA=0.01; EPS=0.003; S_TP=0.0002; S_SL=0.0005
PHI_FLOOR=0.001; SL_BAND=0.05; TP_BAND=0.005

def hit_dist(P0,U,L,sig):
    a=math.log(U/P0); b=math.log(P0/L); w=a+b
    def S(t): return sum(4/(n*math.pi)*math.sin(n*math.pi*b/w)
                         *math.exp(-(n*math.pi)**2*sig**2*t/(2*w*w)) for n in range(1,400,2))
    def q(p):
        lo,hi=0.0,a*b/sig**2*50
        for _ in range(100):
            mid=(lo+hi)/2; lo,hi=(mid,hi) if 1-S(mid)<p else (lo,mid)
        return lo
    return dict(mean=a*b/sig**2, eup=(w*w-b*b)/(3*sig**2), edn=b*(2*w-b)/(3*sig**2),
                med=q(0.5), q90=q(0.9), p1d=1-S(1.0), p7d=1-S(7.0))

def bet(P0,U,L,C,direction='up',lot=0.01,tick=0.01,m=0.02,Lmax=25,sig=0.046,phi=0.0003,phi7max=0.00083):
    P=(P0-L)/(U-L) if direction=='up' else (U-P0)/(U-L)
    h=hit_dist(P0,U,L,sig); H=h['q90']; phis=max(abs(phi),abs(phi7max),PHI_FLOOR)
    if direction=='up':
        Pin=P0*(1+EPS); Ls=L*(1-DELTA); D=(1-Ls/Pin)+(m+F)*Ls/Pin+F+phis*H
    else:
        Pin=P0*(1-EPS); Us=U*(1+DELTA); D=(Us/Pin-1)+(m+F)*Us/Pin+F+phis*H
    N=min(C/D, C*Lmax/(1+F*Lmax))
    lots=math.floor(N/(Pin*lot)+1e-9); q=lots*lot; Nw=q*Pin
    if direction=='up':
        liq0=(q*Pin-(C-F*Nw))/(q*(1-m)); liqH=(q*Pin-(C-F*Nw-phis*Nw*H))/(q*(1-m))
        bk=(q*Pin-(C-F*Nw-phis*Nw*H))/(q*(1-F))
        sl=max(math.floor(L*(1-SL_BAND)/tick), math.ceil(bk*1.001/tick))*tick; ok=liqH<=Ls
    else:
        liq0=(q*Pin+C-F*Nw)/(q*(1+m)); liqH=(q*Pin+C-F*Nw-phis*Nw*H)/(q*(1+m))
        bk=(q*Pin+C-F*Nw-phis*Nw*H)/(q*(1+F))
        sl=min(math.ceil(U*(1+SL_BAND)/tick), math.floor(bk*0.999/tick))*tick; ok=liqH>=Us
    Pf=P0; N0=q*Pf
    if direction=='up':
        xu=U*(1-S_TP); xl=L*(1-S_SL)
        W=q*(xu-Pf)-F*N0-F*q*xu-phi*N0*h['eup']
        Lo=min(C,q*(Pf-xl)+F*N0+F*q*xl+phi*N0*h['edn'])
        rev=BUILDER*(N0+P*q*xu+(1-P)*q*xl)
    else:
        xl=L*(1+S_TP); xu=U*(1+S_SL)
        W=q*(Pf-xl)-F*N0-F*q*xl+phi*N0*h['edn']
        Lo=min(C,q*(xu-Pf)+F*N0+F*q*xu-phi*N0*h['eup'])
        rev=BUILDER*(N0+P*q*xl+(1-P)*q*xu)
    return dict(P=P,lots=lots,N=N0,lev=N0/C,liq0=liq0,liqH=liqH,bk=bk,sl_exec=sl,ok=ok,
                R_win=C+W,R_lose=C-Lo,pi=Lo/(W+Lo),cost=-(P*W-(1-P)*Lo),rev=rev,**h)
```

Outputs at the §4.8 inputs: A → 152 lots, N $94.29, liq0 $56.83, liqH $57.35, SL $56.31, R_win $21.79, R_lose $3.58, cost $0.30, rev $0.094. B → 91 lots, R_win $13.62, R_lose $2.70. C (P0 $73, $85/$67) → 107 lots, R_win $22.50, R_lose $3.29.

## Appendix B: what changed from the v1.0 draft

- Sizing now uses the worst allowed fill everywhere; all examples, presets, the cost table, ticket copy, video and pitch line are recomputed (v1.0 examples silently used ε = 0).
- Funding reserve uses a stressed rate (≥ 0.1%/day, both sides) over the 90th-percentile hitting time instead of spot × 2·E[τ].
- SL execution limit clamped at the bankruptcy price instead of a flat 5%.
- ¢ price removed from main screens; ticket shows chance + get-back amounts + worst case. Presets show live get-back amounts, not "2:1"/"2x"; Quick is ±4%.
- Median settle time instead of mean; "at least" amount for the TP band.
- One-signature claim depends on Phase 0 T1 (paths A/B/C). Path B fully specified with `wrapInstructionWithFlight`.
- `targetLeverage` explicitly omitted; duplicate sweep removed from cash-out; cash-out has price limit and all-or-none.
- Phantom submit uses `signAndSendTransaction`; citation corrected.
- MVP scope cut (no worker, polling feed, P0/P1/P2, time-boxes, canary mode, seed bets, test budget).
- Added simulation mode, `/proof`, support/FAQ, Terms/Privacy drafts, sanctions/VPN items, funding helper, PENDING_UNKNOWN / LIQ_RISK / LONG_OPEN states, vocabulary table (§5.3), metrics (§12).
- "No oracle" reworded to "no resolution oracle or dispute".
- Hackathon video lengths and scoring marked self-imposed / not published.
- Kept `https://beta.helius-rpc.com/fast` for Helius Sender: a reviewer proposed `sender.helius-rpc.com`, but the current Helius docs list only the beta host. Tip amounts added.
- F2 no longer uses `/v1/view/trader-capabilities` (it takes no wallet parameter); uses `/v1/view/trader/{pubkey}` + `/v1/invite/check/{wallet}`.
