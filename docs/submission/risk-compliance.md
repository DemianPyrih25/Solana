# Risk and compliance notes

Internal notes for the submission and for anyone asked about risk. Sources: PLAN §3 (D1, D12, D13), §4.9–4.10, §7.8, §11, and the security and settlement reviews of 2026-12-07. **Not legal advice.** The Terms, Privacy and Risk pages in the app are drafts pending counsel review.

## 1. What we promise users, and how the code keeps it

| Promise (on every ticket) | How it holds | Where it can break |
|---|---|---|
| **Max trading loss = your stake** | The stake is the only USDC moved into a separate isolated Phoenix account. Sizing keeps liquidation ≥ 1% beyond the stop at the worst allowed fill and after a stressed funding drain (≥ 0.1%/day over the 90th-percentile settle time). The stop's execution limit is clamped at the bankruptcy price | A price gap past the stop: the bet is liquidated and the user gets back $0, never less. Shown as "Worst case (price gaps past $58): $0" |
| **Both outcomes shown before the bet** | `packages/core` computes "get back if right" and "get back if wrong" net of trading fees and expected funding; every ticket, teaser, preset and share page shows both | Real fills differ slightly; the success card and My Bets recompute at the actual fill |
| **Costs shown separately** | Network/setup rent (first bet per coin), priority fee and Phoenix's $0.50 withdrawal fee are separate lines in dollars | Rent amounts and refundability are measured in Phase 0 T3 |
| **Chance is honest** | Labelled "Chance (from price distance)", P = (P0 − L)/(U − L) | It is a model (driftless price); it is not a forecast |
| **Cash out any time** | Cancel both exits + reduce-only all-or-none close in one atomic transaction | If the book moved, the user is re-quoted |

## 2. Product risks

| Risk | Impact | Mitigation in the MVP |
|---|---|---|
| Sizing error → liquidation instead of stop | stake lost | Worst-fill sizing + stressed funding; second check against Phoenix's own liquidation estimate (shifted to the worst fill); post-fill check → "Cash out recommended" + ops alert. North-star guardrail: **liquidations = 0** |
| Funding spike (SOL cap 0.21%/h) | buffer erodes | LIQ_RISK and LONG_OPEN states; user prompted to cash out |
| Stop can't fill in a fast move | liquidation | Stop band down to bankruptcy, majors only (SOL/ETH/BTC), watchdog; loss still capped at the stake |
| Target fires but doesn't fill | win not realized | 0.5% target band; "Target reached, tap to collect" |
| A stop leg disappears / partial liquidation | position unprotected | Watchdog shows LIQ_RISK ("Cash out recommended") and raises `triggers_missing` / `position_reduced` / `stop_stuck` alerts |
| Same-coin bets merge on Phoenix | wrong payouts | One open bet per coin per wallet, checked against Phoenix positions and re-checked after insert (race-safe) |
| Phoenix or RPC outage | bets can't open or settle | Read-only banner, Bet disabled; settlement resumes from Phoenix positions on the next read or cron run |
| Unverified Phoenix behaviour | wrong assumptions | Listed in STATUS §6 and PLAN §11.4; the Phoenix questions are posted on Day 0 |

## 3. Custody and transaction security

- **No custody.** The server never holds user keys or funds and never signs a bet, cash-out or onboarding transaction for a user. Users sign in their own wallet; the user is fee payer and sole signer (D9).
- **Program allow-list** before any transaction is returned and again in the browser before signing: ComputeBudget, Phoenix, Flight, Ember, Token, ATA, System, Memo. Instructions from Phoenix's order builders may only call Phoenix, Flight or Ember.
- **Every transaction is simulated** before it is returned; the compute limit is measured from the simulation.
- **Signatures are verified on chain** before they change a bet: fee payer = the bet's wallet, and the memo = `before:v1:<betId>`.
- **The server never trusts client numbers:** `POST /api/bets` takes only `{quoteId, wallet}`; quotes are single-use, wallet-bound and re-quoted from Phoenix.
- **Rate limits** on quote, bet, onboarding and per-wallet read routes (per server instance).
- **Secrets:** only server-side env vars (RPC key, DB URL, cron secret). The builder authority is a public key; the builder wallet is cold. Operator test keys stay outside the repo and are never on Vercel.
- **Open item:** wallet ownership is not proven per request (griefing can block a victim's coin for ≥ 90 s). The fix (wallet session cookie) is designed but needs a decision; see STATUS §6.

## 4. Compliance

- **Restricted regions (Phoenix ToS §2.2):** US, Canada, UK, and sanctioned territories (Cuba, Iran, North Korea, Syria, Russia, Belarus, Crimea and occupied regions of Ukraine; not exhaustive). Before blocks them server-side on every build and submit endpoint using the platform geo header (Vercel by default; Cloudflare only if configured). Unknown country = blocked in production.
- **VPN/proxy/Tor (§2.3):** banned in the Terms and the attestation. No IP-intelligence provider is wired in yet (UNVERIFIED, V1). We never suggest using a VPN.
- **18+ (§2.1):** attested in a wallet-signed message, stored with the attestation version, country and time.
- **Restricted visitors (§2.8):** simulation mode only (live quotes, no transaction), plus `/proof`.
- **Independent interface:** footer text "Before is an independent interface. Orders execute on Phoenix." Phoenix's restrictions apply to its own interface (§1.4); Before's compliance is our own job.
- **Gambling and retail-derivatives framing:** "bet" and "chance" on leveraged perps may fall under gambling or derivatives rules in target countries. Counsel review is required before a public launch. Until then: no prizes, bonuses, deposit matches or marketing to restricted regions.
- **Responsible gambling (MVP):** max loss shown everywhere, $100 stake cap, $5 minimum, 18+ attestation. V1: loss/deposit limits, cool-off, self-exclusion, reality checks.
- **Privacy:** we store wallet address, attestation message and signature, IP country (not the IP) and product events. The feed shows truncated wallets and bucketed amounts with a 10 s delay. Privacy page is a draft.
- **Sanctions screening** of wallets is planned (P1/V1), not live.

## 5. Disclosures for the submission

- Canary (team test) bets use close levels for fast settlement, are flagged in the database and labelled on `/proof`.
- Who funded friends' bets: `<fill in>`. If the team funded them, say so plainly so it doesn't read as incentivized usage.
- Judges in restricted regions see simulation mode; the video is recorded from an eligible country without a VPN.
- Settlement fixtures used in the automated tests were constructed from a recorded live quote until canary bets provided real closes (`<replaced: yes/no>`).
