# tools/ — operator scripts and the Phase 0 runbook

PLAN.md calls this folder `scripts/`. It is **`tools/`** here because the root `scripts/` folder holds the pen.dev design scripts.

| Script | What | Default |
|---|---|---|
| `src/spike-bet.ts` (`pnpm --filter @before/tools spike …`) | Phase 0 mainnet spike, tests T1–T9 (PLAN §8.1) as a guided CLI | **dry run** |
| `src/create-alt.ts` (`pnpm --filter @before/tools alt …`) | Our address lookup table (PLAN §7.3) | **dry run** |

**Safety rails (in the code, not just this doc).**
- Without `--live`, nothing is signed or sent, and no `/v1/ix/*` builder route is called. Dry runs only print what would be requested. `--fetch` adds read-only GETs for the live mark price and market params.
- `--live` needs `BEFORE_SPIKE_KEYPAIR` (a keypair file **you** created for a **test** wallet), `HELIUS_RPC_URL` and `FLIGHT_BUILDER_AUTHORITY`. It also needs an interactive terminal: piped stdin is refused.
- You type `YES` once to start the run, and again before **every** transaction. Each transaction is printed first: size, programs, signers and the unsigned base64. The signed base64 is printed right before it is sent.
- A transaction is refused before signing if it calls a program outside the PLAN §7.8 allow-list (ComputeBudget, Phoenix, Flight, Ember, Token, ATA, System, Memo), needs any signer besides the test wallet, or is over 1,232 bytes.
- A transaction that fails simulation is not sent. The one exception is T4, which asks first.
- The stake is capped at $20 and the range at 0.5–5%. The defaults follow PLAN §8.5: **$5 at ±0.6%**.
- Sizing always runs the §4.4 liquidation check from `@before/core` at the worst fill. A bet that fails the check is refused.
- These tools never generate, print or store secret keys.
- Run records (wallet addresses, signatures, request bodies) go to `tools/.spike/`, which is gitignored.

**Where the logic lives.** Bet math (levels, sizing, ticks, SL clamp) comes from `@before/core`. REST bodies come from `@before/phoenix` (`buildBracketOpenRequest`, `buildCancelConditionalOrderRequest`, `buildReduceOnlyCloseRequest`). Phoenix programs, PDAs, deposits, the path-B flow and Flight routing come from `@ellipsis-labs/rise@0.13.0`, pinned exactly. Transactions are built with `@solana/kit` 8.6.0: v0 message, user as fee payer and sole signer, ComputeBudget first, and Memo `before:v1:…` on `MemoSq4gq…` last.

---

## PHASE 0 RUNBOOK (Dec 6 → Dec 7 00:00 UTC)

Work through the steps in order and tick them off. Paste every result into the **findings table** at the bottom. That table is the Phase 0 acceptance artifact (PLAN §2 step 2).

### 0. One-time local setup

```sh
pnpm install
cp .env.example .env.local          # at the repo root; .env.local is gitignored
pnpm --filter @before/tools spike   # prints the checklist (dry run, offline)
```

Use Git Bash or PowerShell from the repo root. All commands below are run from the repo root.

### 1. Accounts to create (your job, ~1 h)

| # | Account | How | Put in `.env.local` |
|---|---|---|---|
| 1 | **Builder wallet** (cold) | A new wallet used only as the Flight builder authority. Use a hardware wallet or a dedicated Phantom/Solflare account. Its key never goes into this repo or `.env.local`. Fund it with ~0.05 SOL for registration rent and fees (estimate, UNVERIFIED). | `FLIGHT_BUILDER_AUTHORITY=<its public key>` |
| 2 | **Flight builder registration** | https://flight.phoenix.trade → register with the builder wallet, **fee = 5 bps** (PLAN D8). If Flight asks for an existing Phoenix trader account first, see the note below. Then **set the onboarding key** (dashboard, or Rise `flight.buildSetOnboarderSignerIx`). **Write down the remaining onboarding allowance** (setup log below). It decides whether 15–30 friends' bets are possible. | — |
| 3 | **Helius** Developer plan (free during the hackathon) | https://dashboard.helius.dev → new project → mainnet RPC URL | `HELIUS_RPC_URL=https://mainnet.helius-rpc.com/?api-key=…` |
| 4 | **OrbitFlare** free tier (read fallback) | https://orbitflare.com → mainnet RPC URL | `ORBITFLARE_RPC_URL=…` |
| 5 | **Phoenix Discord** | Post the 14 questions from PLAN §11.4 and link the thread in the setup log | — |

> **Flight needs a trader account first?** PLAN marks this UNVERIFIED. If it does, onboard the builder wallet through the API (step 3 below, run once with `BEFORE_SPIKE_KEYPAIR` pointing at the builder key file). If the builder key lives on a hardware wallet, onboard it from the Phoenix app or ask in Discord. Do not put a hardware-wallet key in a file.

### 2. Test wallets and funding (PLAN §8.5: Phase 0 = $60 USDC + 0.5 SOL)

Create **fresh** wallets. T1 needs a wallet that has never touched Phoenix. Create the keypair files yourself, **outside the repo**:

```sh
solana-keygen new --no-bip39-passphrase -o ~/.config/solana/before-spike-a.json
solana-keygen new --no-bip39-passphrase -o ~/.config/solana/before-spike-b.json
solana-keygen new --no-bip39-passphrase -o ~/.config/solana/before-spike-c.json   # optional
solana-keygen pubkey ~/.config/solana/before-spike-a.json
```

| Wallet | Used for | Fund with |
|---|---|---|
| **A** | onboard → T1 (from zero) → T2 → T4 → T5 → T6 → T7 | **$30 USDC + 0.20 SOL** |
| **B** | T8 concurrency, and the second ALT sample | **$20 USDC + 0.15 SOL** |
| **C** (optional) | T1 retries with path B or C if A refuses, on another fresh wallet | **$10 USDC + 0.15 SOL** |

Send **USDC (SPL, mainnet)** to the wallet address. Do **not** deposit it into Phoenix yourself: T1 has to start from a Phoenix balance of 0. Each $5 bet at ±0.6% risks about $1, covering fees (~$0.21 round trip) and the move to the stop.

Point the tools at wallet A:

```sh
# .env.local
BEFORE_SPIKE_KEYPAIR=C:/Users/<you>/.config/solana/before-spike-a.json
```

### 3. Commands, in order

`$ spike` below stands for `pnpm --filter @before/tools spike`. Run each command **without** `--live` first and read the dry run. Then add `--live`.

| Step | Command | What happens | Signs? |
|---|---|---|---|
| 3.1 | `$ spike t9 --live` | Rise import in Node, `/v1/candles` params, CORS headers (GET only) | no |
| 3.2 | `$ spike onboard --live` | API onboarding of wallet A: `build-register-ixs` → print → simulate → YES → you sign → Phoenix co-signs and sends through `send-register-ixs`. Record the signature. | yes (1) |
| 3.3 | `$ spike t3 --live --sig <onboard sig>` | Rent of the cross trader account and who paid it | no |
| 3.4 | *optional* `pnpm --filter @before/tools alt --fetch`, then `… alt --live` | Creates our ALT from Rise and snapshot addresses (1 create + 2 extend txs). Put `BEFORE_ALT_ADDRESS=…` in `.env.local`. To also add REST-builder accounts, wait until wallets A and B are both onboarded and re-run with `--sample-authority <A> --sample-authority <B>`; it only appends addresses that are missing. | yes (3) |
| 3.5 | `$ spike t1 --live` | **T1 path A.** Reads trader state (expects $0), adds the Rise deposit instructions, then POST `place-isolated-market-order-enhanced` with the §4.6 bracket. Composes **one** transaction: ComputeBudget, deposit, open, bracket, Memo. It prints bytes, CU and Phoenix's liquidation estimate against ours, then sends. If REST **refuses** (e.g. "Insufficient transferable funds"), it records the error and stops. | yes (1) |
| 3.6 | only if 3.5 was refused: on wallet C, `$ spike t1 --live --path b`, then `--path c` if B fails | Path B is the Rise `buildPlaceMarketOrderFlow` (Flight-wrapped) plus the REST position bracket. If the bracket route refuses before the position exists, it sends the bracket as a second tx. Path C is a deposit tx, then a REST open tx. | yes (1–2) |
| 3.7 | `$ spike t3 --live --sig <T1 sig>` | Rent for the isolated child, conditional-orders account and ATA; tx fee and priority fee | no |
| 3.8 | `$ spike t2 --live` (records T2) | Opens a second bracket bet (deposits only if cross collateral < $5) and prints the trigger rows. **Leave this bet running for T5.** | yes (1) |
| 3.9 | `$ spike t7 --live` | Isolated collateral against `transferAmount − open fee`, and Phoenix's liquidation price against §4.4 at the actual fill (uses the last run record) | no |
| 3.10 | `$ spike t4 --live` | Entry limit set 1% on the wrong side. Simulation should fail; type YES to send it anyway and see whether the whole tx reverts, collateral transfer included. | yes (1) |
| 3.11 | `$ spike t5 --live` | Polls every 15 s until the T2 bet settles, then prints `closeReason`, leftover triggers and the timing of the collateral sweep. Usually under an hour at ±0.6%. | no |
| 3.12 | `$ spike t2 --live`, then `$ spike t6 --live` | Opens a bet, then cashes it out: cancels both triggers and closes reduce-only in one tx. Record the Solscan link. | yes (2) |
| 3.13 | wallet B: `BEFORE_SPIKE_KEYPAIR=…-b.json`, `$ spike onboard --live`, `$ spike t8 --live --via rest`, `$ spike t8 --live --via rest` (second concurrent SOL bet), `$ spike t8 --live --via rise --subaccount 2`, `$ spike status --live` | Shows whether two REST bets merge into one isolated subaccount and whether an explicit Rise `subaccountIndex` keeps them apart | yes (4+) |
| 3.14 | `$ spike cashout --live` on any bet still open | Tidy up: cash out, leaving no stray triggers | yes |

Useful flags: `--dir down` (short / "down first"), `--symbol ETH|BTC`, `--side-style bidask` (if `"buy"/"sell"` is rejected; record which spelling works), `--deposit always|never`, `--cu-price <µlamports>` (fallback when the Helius estimate fails), `--cond-index <n>` (T6, if trigger index detection fails), `--fetch` (dry run with live prices). Full list: `$ spike --help`.

### 4. Choosing path A / B / C (PLAN §3 D4)

Decide **by Dec 7 00:00 UTC**, write it in the setup log and tell the app agent.

1. **A**: T1 path A confirmed as **one** 1-signer tx, ≤ 1,232 bytes (≤ 1,100 preferred; use the ALT if over), and T2 shows both trigger rows. Copy: "one signature per bet".
2. **C**: REST refused the zero-balance build (balance checked at build time) but the same open works once funded. Copy: "one signature per bet once funded" plus a one-time funding tx.
3. **B**: only if REST fails for some other reason and the Rise flow plus bracket goes through as **one** tx. If the bracket needed a second tx, B is no better than C; pick C.
4. Over 1,232 bytes even with the ALT: drop step 3 (child→parent transfer) per §7.3, or use C.

Then answer the time-box question in PLAN §2: is Phase 0 green? If not, use the fallback (B or C) and freeze scope to P0.

### 5. Setup log (fill in)

| Item | Value |
|---|---|
| Builder authority (public key) | |
| Flight registration tx / date | |
| Builder fee | 5 bps |
| Onboarding key set (public key) | |
| **Remaining onboarding allowance** | |
| Flight needed an existing trader account first? | |
| Helius plan / OrbitFlare plan | |
| Phoenix Discord thread (§11.4 questions) | |
| Wallet A / B / C public keys | |
| ALT address (`BEFORE_ALT_ADDRESS`) | |
| **Path chosen (A / B / C) and why** | |

### 6. Findings table (resolves T1–T9; PLAN §8.1 acceptance)

Fill in every cell. Paste Solscan links in full. Write UNVERIFIED wherever the answer is still a guess.

| Test | Question | Result | Evidence (Solscan link / output excerpt) | Notes |
|---|---|---|---|---|
| **T1** | One 1-signer tx from a zero Phoenix balance via REST (path A)? Bytes, CU. If not, B? If not, C? | | | |
| **T2** | `greaterTrigger`/`lessTrigger` with `orderKind:"ioc"` accepted? Trigger rows in trader state? Side spelling that works? | | | |
| **T3** | Rent: cross account, isolated child, conditional-orders account, ATA (lamports, payer, refundable?); priority fee | | | |
| **T4** | IOC can't fill: does the whole tx revert, collateral transfer included? | | | |
| **T5** | Auto-settle: `closeReason`; other leg cancelled (OCO)?; collateral swept to parent, and how fast?; builder fee direct or pending? | | | |
| **T6** | Cash out (cancel + reduce-only): right subaccount? sweep happened? | | | |
| **T7** | Isolated collateral = `transferAmount` − open fee? Phoenix liq estimate vs §4.4 at actual fill ($, %) | | | |
| **T8** | 2nd concurrent SOL bet: REST merges or separates? Rise with explicit `subaccountIndex` separate? | | | |
| **T9** | Rise import in Node; `/v1/candles` params; CORS on REST and WS from a browser | Pre-check (read-only, 2026-12-06 23:2x UTC): Rise 0.13.0 imports in Node v24.14.1. `GET /v1/candles/SOL?timeframe=1h&limit=3` returns 3 rows with `markClose`. `GET /v1/market/SOL/mark-price` with an `Origin` header returns `access-control-allow-origin: *`; preflight `allow-methods *`. **Still to do: browser WS check (`spike t9` prints the snippet).** | `spike t9 --live` output | |

**Acceptance (PLAN §8.1):** 2 Solscan links, one auto-settled (T5) and one cashed out (T6); this table complete; path chosen.

### 7. Costs ledger (for the ticket's setup line, PLAN D1)

| Account | Lamports | SOL | Paid by | Refundable? | Source tx |
|---|---|---|---|---|---|
| Cross trader account (onboarding) | | | | | |
| Isolated child subaccount | | | | | |
| Conditional-orders account | | | | | |
| USDC ATA / Phoenix ATA | | | | | |
| Typical priority fee per bet | | | | | |
