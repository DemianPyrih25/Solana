# Before: status and finish-line runbook

Written 2026-12-07 ~02:00 UTC. **Submit by 2026-12-08 18:00 UTC** (the form closes 21:00 UTC; the last 3 h are buffer).
Spec: [PLAN.md](PLAN.md). Judge-facing overview: [README.md](../README.md). Submission kit: [submission/](submission/).

---

## 1. What is done

All of the code in PLAN §2 steps 3, 5, 6, 7 and 9 is built and tested **offline**: against recorded live Phoenix responses, a recorded live mainnet simulation and an in-memory database. **No real bet has been placed yet.** Real bets need the accounts, keys and funds in §4, and only you can provide those.

| Area | State |
|---|---|
| `packages/core` (bet math, PLAN §4 + Appendix A) | Done. Python reference `reference/bet.py`, TypeScript port, golden tests (1¢), property tests |
| `packages/phoenix` (REST client, unsigned tx composer) | Done. Bracket open, cancel + reduce-only close, API onboarding, allow-list, simulate at 1.4M CU then set limit = used × 1.15 + 20k |
| `packages/db` (Drizzle, Postgres / embedded PGlite) | Done. Migrations embedded; refuses to start on Vercel without `DATABASE_URL` |
| `apps/web` UI | Landing, markets, market screen (chart, draggable levels, live presets, flip), ticket with both get-back amounts, connect (Solflare, Phantom, Backpack; mobile deep links), attestation, API onboarding, one-signature bet, success card, My Bets (tug-of-war, cash out, collect, settled list), `/proof`, `/stats`, `/b/<code>` share page + OG image, FAQ, Terms/Privacy/Risk drafts, simulation mode, light/dark |
| `apps/web` API | `/api/geo`, `/api/attest`, `/api/onboard`, `/api/markets`, `/api/quote`, `/api/bets`, `/api/bets/:id/submit`, `/api/bets/:id/close`, `/api/me/bets`, `/api/me/balance`, `/api/feed`, `/api/proof`, `/api/stats`, `/api/events`, `/api/share/:code`, `/api/og/:code`, `/api/cron/reconcile` |
| Settlement (PLAN §4.9) | Reconcile on read + 1-minute cron; WON / LOST_STOP / LOST_LIQUIDATED / CASHED_OUT / CLOSED_* / PENDING_UNKNOWN / LIQ_RISK / TRIGGER_STUCK / LONG_OPEN; 22 adversarial tests |
| Security review | 7 issues fixed (forged signatures, memo spoofing, builder-reply program check, geo-header bypass, rate limits, …). One open item, see §6 |
| Dry run without signing (`apps/web/src/server/bets/dryrun.test.ts`) | Quote → `POST /api/bets` → unsigned tx: 1 signer (the user, who also pays the fee), only allow-listed programs, memo `before:v1:<id>`, 926 bytes, CU limit 969,038 (matches the live Phoenix simulation). Reconcile to WON / LOST_STOP / CASHED_OUT within 1¢ on **constructed** fixtures |
| `tools/` | Phase 0 spike CLI (T1–T9) and ALT creation; dry run by default, double YES before every signature |
| Deployment config | `apps/web/vercel.json` (Hobby plan: no cron; same as `apps/web/vercel.hobby.json`), root `.vercelignore` (keeps `.env*` and design files out of the upload). See §3 |
| Docs | README (judges first), this file, `submission/` (video script + shot list, demo checklist, form answers draft, risk and compliance notes) |

**Not built (MVP cut, stated in the README):** in-app withdraw to wallet (users withdraw on Phoenix; the $0.50 fee is shown everywhere), Flight onboarding paid by Before (the web app uses API onboarding: one extra signature on the first visit; `FLIGHT_ONBOARDING=1` has no effect because no Flight onboarder is wired in), path B in the web app (`BET_PATH` accepts only A or C), Solana Actions, World ID, leaderboard, WebSocket worker.

## 2. Test and build results

Final run, 2026-12-07 ~02:10 UTC (Windows 11, Node 24, pnpm 10).

| Command | Result |
|---|---|
| `pnpm -r typecheck` | Exit 0: all 5 packages (core, phoenix, db, tools, web) |
| `pnpm -r test` | Exit 0: core 268, phoenix 130 (+5 opt-in live tests skipped), db 40, tools 38, web 298 (25 files). 774 passed, 0 failed |
| `pnpm --filter @before/web lint` | Exit 0, no warnings |
| `pnpm --filter @before/web build` | Passed with no warnings in the ship-prep phase (run twice). Not re-run here because the dev server was running |
| Browser matrix (ship-prep phase) | 14 pages × 390/1440 px × dark/light: no horizontal overflow, correct theme, no console errors except a dev-only "Encountered a script tag…" on an unknown `/b/<code>` |
| Security headers (dev server, `curl -sI http://localhost:3000/`) | CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` present. HSTS is added only in production builds (`next.config.ts`); check it on Vercel (§4, step R6) |
| Cron guard (dev server) | `GET /api/cron/reconcile` without `CRON_SECRET` configured → `503 NOT_CONFIGURED`; with a wrong secret → `401` (route tests) |

## 3. Deployment (Vercel)

### Files

| File | Purpose |
|---|---|
| `apps/web/vercel.json` | **Currently the Hobby config** (copied from `vercel.hobby.json` for the hackathon deploy): `framework: nextjs`, no cron. **Vercel Hobby only allows daily crons and refuses a deployment with a per-minute schedule.** On Pro, with a database and real bets on, add the 1-minute cron back: `"crons": [{ "path": "/api/cron/reconcile", "schedule": "* * * * *" }]`. Vercel then sends `Authorization: Bearer $CRON_SECRET` (when `CRON_SECRET` is set); the route compares it in constant time. Crons run on production deployments only |
| `apps/web/vercel.hobby.json` | `framework: nextjs`, no cron (identical to `vercel.json` today). With a database on Hobby, use the external scheduler below |
| `.vercelignore` (repo root) | Stops the CLI from uploading `.env*`, `.data/`, `node_modules`, `.next` and the design files. Root `shaders/` must stay: `apps/web` copies it at build time |

**Cron on Hobby (external scheduler).** At https://cron-job.org (free, 1-minute interval): URL `https://<your-domain>/api/cron/reconcile`, method GET, header `Authorization: Bearer <CRON_SECRET>`, every minute. Acceptance: its history shows HTTP 200. Without any cron, bets still settle when someone opens My Bets or `/proof` (reconcile on read), but alerts and the watchdog run only on reads.

### Hackathon deploy without a database (demo-only)

The app builds and runs on Vercel **without `DATABASE_URL`** as long as real bets are off (`NEXT_PUBLIC_REAL_BETS` unset). One switch decides it, `dbMode()` in `apps/web/src/server/db-mode.ts`:

| Condition | `dbMode()` |
|---|---|
| `DATABASE_URL` set | `postgres` |
| no `DATABASE_URL`, real bets off, and `VERCEL` set or `NODE_ENV=production` (incl. a local `next start`) | **`off`** |
| anything else (local `pnpm dev`, tests) | `pglite` (embedded store under `.data/pglite`, unchanged) |

In `off` mode nothing opens a database (no Postgres connection, no PGlite) and:

- Markets, candles, price paths and `POST /api/quote` work as always; quotes stay in memory for their 15 s TTL (same numbers, no persistence).
- `/api/proof` → no bets, `/api/proof/exists` → `{realBets:false}`, `/api/feed` → no items, `/api/stats` → zeros, `/leaderboard` → open seats and "No players ranked yet": the normal empty states.
- `/b/<code>` → not-found page, `/api/share/<code>` → `404`, `/api/og/<code>` → the generic card (no shared bets exist).
- `POST /api/events` → `202 {accepted:0}` (validated, dropped).
- Real-bet routes (`POST /api/bets`, `/api/bets/:id/submit`, `/api/bets/:id/close`, `/api/me/bets`, `/api/me/balance`, `GET`/`POST /api/attest`, `POST /api/onboard`) → `503 {"error":{"code":"REAL_BETS_DISABLED"}}`; the UI cannot reach them while real bets are off.
- `GET /api/cron/reconcile` → `200 {"ok":true,"skipped":"no database"}` (still `401` on a wrong secret when `CRON_SECRET` is set). No cron is configured (`vercel.json` is the Hobby config).

For this deploy set **only** the optional `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_SUPPORT_URL` (and the optional footer links `NEXT_PUBLIC_X_URL` / `NEXT_PUBLIC_TELEGRAM_URL` / `NEXT_PUBLIC_GITHUB_URL` / `NEXT_PUBLIC_DISCORD_URL`). Do **not** set `DATABASE_URL`, `NEXT_PUBLIC_REAL_BETS`, `GEO_ALLOW_UNKNOWN` or anything in the "must not be set" rows below. Turning real bets on later needs `DATABASE_URL` (plus the "required for bets" rows): with `NEXT_PUBLIC_REAL_BETS=1` and no `DATABASE_URL` the db client refuses on Vercel with a clear `503 NOT_CONFIGURED`.

### Project settings (one time, Vercel dashboard → Project → Settings)

- **Root Directory:** `apps/web`. Keep "Include files outside the root directory in the Build Step" **on** (the workspace packages and `design/shaders/` live outside it).
- **Framework:** Next.js. Build and install commands: defaults (pnpm is detected from `pnpm-lock.yaml` at the repo root).
- **Node.js version:** 24.x.
- Deploy either by importing the private GitHub repo in the Vercel dashboard (Add New → Project → Import, Root Directory `apps/web`), or with the CLI from the **repo root**: `pnpm dlx vercel@latest deploy --prod`.

### Environment variables

Set them with `pnpm dlx vercel@latest env add <NAME> production` (or in the dashboard). `NEXT_PUBLIC_*` values are inlined at build time: redeploy after changing them. "Production" below means the full deploy with real bets; the demo-only column is the hackathon deploy above.

| Variable | Production | What / where it comes from |
|---|---|---|
| `DATABASE_URL` | **Required for real bets** (demo-only: **leave unset**) | Supabase → Connect → **Transaction pooler** URI (port 6543). The client already uses `prepare: false`. Unset with real bets off = `dbMode()` `off` (no database, see above); unset with `NEXT_PUBLIC_REAL_BETS=1` = the db client refuses on Vercel (`503 NOT_CONFIGURED`) |
| `NEXT_PUBLIC_REAL_BETS` | Set `1` only with a database (demo-only: **leave unset**) | Real-bet switch (`src/lib/session/real-bets.ts`); also keeps `dbMode()` on |
| `DB_POOL_MAX` | Recommended `1` | Connections per serverless instance (default 5) |
| `DB_AUTO_MIGRATE` | Leave empty | Run `db:migrate` yourself (§4 R5) |
| `FLIGHT_BUILDER_AUTHORITY` | **Required for bets** | Public key of the builder wallet registered at Flight. Without it `POST /api/bets` returns `503 NOT_CONFIGURED` |
| `HELIUS_RPC_URL` | **Required for bets** | Helius dashboard → mainnet RPC URL (contains the API key; server only). Without it the public mainnet RPC is used, which is rate-limited and not fit for sending |
| `ORBITFLARE_RPC_URL` | Optional | Used only when Helius is not set |
| `SOLANA_RPC_URL` | Optional | Explicit RPC; Helius wins if both are set |
| `CRON_SECRET` | **Required with a database** (demo-only: optional, no cron) | Random string, e.g. `openssl rand -hex 32`. With a database and no secret the cron route answers 503; in `dbMode()` `off` it answers 200 skipped (secret still checked when set) |
| `BEFORE_ALT_ADDRESS` | **Required for one-tx bets from zero balance** | Printed by `pnpm --filter @before/tools alt --live` (§4 R4.4) |
| `BET_PATH` | Set after Phase 0 | `A` (default: deposit inside the bet tx) or `C` (separate one-time funding tx). Path B is not supported by the web app. (The tools and `packages/phoenix` read `BEFORE_OPEN_PATH`; set both to the same letter) |
| `PHOENIX_SIDE_STYLE` | Set after T2 | `buysell` (default) or `bidask`, whichever spelling T2 accepted |
| `CANARY_WALLETS` | Set for seed bets | Comma-separated operator wallet public keys allowed to use close levels (D13) |
| `NEXT_PUBLIC_SITE_URL` | **Required** (demo-only: recommended) | e.g. `https://before.vercel.app`; used for share and OG URLs |
| `NEXT_PUBLIC_SUPPORT_URL` | **Required** (demo-only: recommended) | Telegram/Discord invite or `mailto:` (PLAN Q-T3). Empty = links go to `/faq#support` |
| `GEO_HEADER_SOURCE` | Leave empty | Defaults to `vercel` on Vercel. Set `cloudflare` only if Cloudflare proxies in front of Vercel |
| `GEO_ALLOW_UNKNOWN` | **Leave empty** | Production default blocks visitors without a geo header |
| `FALLBACK_CU_PRICE` | Optional | Priority fee in µlamports/CU when Helius has no estimate (default 50000) |
| `ATTEST_VERSION` | Optional | Bump to make everyone re-attest |
| `PHOENIX_API_BASE` | Optional | Default `https://perp-api.phoenix.trade` |
| `FLIGHT_ONBOARDING` | Leave empty | No Flight onboarder is wired in yet; has no effect |
| **Must not be set in production** | | `NEXT_PUBLIC_USE_MOCKS` (would show mock data), `NEXT_PUBLIC_MOCK_COUNTRY`, `BET_STORE`, `PGLITE_DATA_DIR`, `GEO_OVERRIDE_COUNTRY` and `BEFORE_SHOW_DEMO` (both ignored in production anyway) |
| **Never on Vercel** | | `BEFORE_SPIKE_KEYPAIR` (a test-wallet key file path for `tools/` only), `BEFORE_CU_LIMIT`, `BEFORE_CU_PRICE_MICROLAMPORTS`, `BEFORE_OPEN_PATH` (tools), `PHOENIX_LIVE*`, `PHOENIX_RECORD`, `DRYRUN_REPORT` (tests) |

### Security headers

`apps/web/next.config.ts` sends on every route: CSP (`default-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, and in production `Strict-Transport-Security: max-age=63072000; includeSubDomains`. The browser only talks to our own origin; the server does all Phoenix and RPC calls. Known and accepted: `script-src 'unsafe-inline'` (Next's inline payload and the theme script; a nonce-based CSP is the upgrade path).

---

## 4. USER RUNBOOK (ordered, times in UTC)

Phase 0's planned time-box (Dec 7 00:00) has already passed. The plan below fits the rest into the time left, and the fallbacks from PLAN §2 apply. Rows marked ∥ can run in parallel with the rows around them. Record every result in `tools/README.md` §5–§7; the README's `<TODO>`s are filled from there.

### Dec 7, 02:00–05:00: accounts

| # | When | Step | Command / URL | Acceptance check |
|---|---|---|---|---|
| R1 | 02:00–02:30 | Post the 14 Phoenix questions (PLAN §11.4) | Phoenix Discord (invite link on https://phoenix.trade), builders/dev channel | Thread link written in `tools/README.md` §5 |
| R2 | 02:30–03:30 | Builder wallet (cold, hardware or dedicated account; ~0.05 SOL) → **Flight builder registration, fee 5 bps** | https://flight.phoenix.trade | Registration tx on Solscan; builder public key → `FLIGHT_BUILDER_AUTHORITY` in `.env.local`; remaining onboarding allowance written down. If Flight wants a trader account first: `tools/README.md` §1 note |
| R3 ∥ | 02:30–03:00 | Helius Developer plan and OrbitFlare free tier | https://dashboard.helius.dev · https://orbitflare.com | `curl -s "$HELIUS_RPC_URL" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}'` prints `"result":"ok"`. URLs in `.env.local` |
| R4 | 03:00–04:00 | Test wallets A, B (C optional) **outside the repo**, then fund them. Plus one **browser** wallet (Solflare or Phantom) as the canary wallet | `solana-keygen new --no-bip39-passphrase -o ~/.config/solana/before-spike-a.json` (and `-b`, `-c`); amounts in `tools/README.md` §2: A $30 USDC + 0.20 SOL, B $20 + 0.15 SOL, C $10 + 0.15 SOL; canary wallet $40 USDC + 0.2 SOL | Solscan shows the USDC and SOL on each address. **Do not deposit into Phoenix** (T1 needs a zero Phoenix balance). `BEFORE_SPIKE_KEYPAIR=<path to A>` in `.env.local` |
| R5 ∥ | 03:00–04:00 | **Supabase** project (region close to Vercel `iad1`, e.g. us-east-1) → apply migrations | https://supabase.com/dashboard → New project → Connect. Then, from the repo root in Git Bash: `DATABASE_URL='<Session pooler URI, port 5432>' pnpm --filter @before/db db:migrate` | Prints the applied migrations; running it again applies nothing. Supabase Table Editor shows `bets`, `quotes`, `users`, … |
| R6 ∥ | 04:00–05:00 | **Vercel** project and first deploy (works before Phase 0: quotes, simulation mode and `/proof` need no builder key) | From the repo root: `pnpm dlx vercel@latest login`, `pnpm dlx vercel@latest link`; dashboard settings per §3; `pnpm dlx vercel@latest env add <NAME> production` for `DATABASE_URL` (transaction pooler, 6543), `DB_POOL_MAX=1`, `HELIUS_RPC_URL`, `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPPORT_URL`; then `pnpm dlx vercel@latest deploy --prod`. Hobby plan: `cp apps/web/vercel.hobby.json apps/web/vercel.json` first and set up cron-job.org (§3) | `curl -sI https://<domain>/` shows `content-security-policy` and `strict-transport-security`; `curl -s https://<domain>/api/markets` lists SOL, ETH, BTC; `curl -s -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/reconcile` returns `{"ok":true,…,"store":"postgres"}`; `/` from an eligible country shows no simulation banner; Vercel → Cron Jobs (or cron-job.org) shows 200s |

### Dec 7, 05:00–13:00: Phase 0 mainnet spike (`tools/`, details in `tools/README.md` §3)

`$ spike` = `pnpm --filter @before/tools spike`. Run each command without `--live` first and read the dry run. Every transaction asks for `YES` before signing.

| # | When | Command | Acceptance check |
|---|---|---|---|
| R7.1 | 05:00 | `$ spike t9 --live` | Rise imports; candles and CORS confirmed. Run the printed WebSocket snippet in a browser console |
| R7.2 | 05:15 | `$ spike onboard --live` (wallet A) | Onboarding signature on Solscan; `curl -s https://perp-api.phoenix.trade/v1/view/trader/<A>` no longer says `uninitialized` |
| R7.3 | 05:30 | `$ spike t3 --live --sig <onboard sig>` | Cross-account rent and payer in the costs ledger (§7) |
| R7.4 | 05:45 | `pnpm --filter @before/tools alt --fetch`, then `pnpm --filter @before/tools alt --live` (3 txs) | ALT address printed → `BEFORE_ALT_ADDRESS` in `.env.local` and on Vercel |
| R7.5 | 06:15 | **`$ spike t1 --live`** (path A from a zero balance) | One 1-signer tx confirmed, ≤ 1,232 bytes; bytes and CU recorded. If REST refuses: R7.6 |
| R7.6 | 06:45 | Only if T1 refused: on wallet C, `$ spike t1 --live --path c` (the web app supports A and C only) | Deposit tx + open tx confirmed. Path chosen = C |
| R7.7 | 07:00 | `$ spike t3 --live --sig <T1 sig>` | Rent for the isolated child, conditional-orders account and ATA; refundable? |
| R7.8 | 07:15 | `$ spike t2 --live` (leave it running for T5) | Both trigger rows appear in trader state; side spelling recorded |
| R7.9 | 07:30 | `$ spike t7 --live` | Isolated collateral = `transferAmount` − open fee (±1¢); Phoenix's liquidation estimate vs ours |
| R7.10 | 07:45 | `$ spike t4 --live` | Whole tx reverts, including the collateral transfer (Solscan shows failed tx, balance unchanged) |
| R7.11 | 08:00–09:00 | `$ spike t5 --live` (polls until the T2 bet settles) | `closeReason` `takeProfit` or `stopLoss`; the other leg is gone; collateral swept. **Solscan link #1 (auto-settled)** |
| R7.12 | 09:00 | `$ spike t2 --live`, then `$ spike t6 --live` | Cash-out tx confirmed, correct subaccount, sweep done. **Solscan link #2 (cashed out)** |
| R7.13 | 09:30–10:30 | Wallet B: `BEFORE_SPIKE_KEYPAIR=…-b.json`, `$ spike onboard --live`, `$ spike t8 --live --via rest` (twice), `$ spike t8 --live --via rise --subaccount 2`, `$ spike status --live` | Merge vs separate recorded (MVP blocks a second bet per coin either way) |
| R7.14 | 10:30 | `$ spike cashout --live` on anything still open | No open positions or triggers left (`$ spike status --live`) |
| R7.15 | 10:30–11:00 | **Settlement facts the web app assumes** (from the review): (a) trader state lists both bracket legs in the TP/SL trigger lists; (b) isolated collateral at open = stake − open fee; (c) `netPnl` already has fees taken out (returned = stake + netPnl); (d) what a re-sent, already-landed tx returns at preflight | Each answered in the findings table. If (a) fails, tell the dev agent before canary bets: every open bet would show "Cash out recommended" |
| R7.16 | 11:00 | Decide the path and set the env | `BET_PATH=A` or `C` (and `BEFORE_OPEN_PATH`), `PHOENIX_SIDE_STYLE` if T2 needed `bidask`, `FLIGHT_BUILDER_AUTHORITY`, `BEFORE_ALT_ADDRESS`, `CANARY_WALLETS=<canary wallet>` on Vercel → redeploy. Path and reason written in `tools/README.md` §5 |

**Time-box fallback:** if Phase 0 is not green by **Dec 7 13:00**, use path C, freeze scope to P0 (bet → My Bets → cash out → `/proof`), and change the "one signature" copy to "one signature per bet once funded".

### Dec 7, 13:00 → Dec 8 06:00: real bets through the app

| # | When | Step | How | Acceptance check |
|---|---|---|---|---|
| R8 | Dec 7 13:00–14:00 | **First app bet** (production, canary wallet) | Open the Vercel URL in the canary browser wallet → connect → attest → set up balance (one extra signature, API onboarding) → SOL, $5, levels ±0.6–1% → place bet | Success card with fill price and both get-back amounts; Solscan tx contains memo `before:v1:<betId>`; the bet is on `/proof` labelled "team test"; Vercel logs show no errors. Time from first visit to confirmed bet ≤ 90 s (PLAN §2 step 5) |
| R9 | Dec 7 14:00 → Dec 8 04:00 | **Canary bets for WON, LOST_STOP and CASHED_OUT** (PLAN §2 step 4), $5 each, ±0.6–1%, both directions, SOL/ETH/BTC, one open bet per coin at a time | Up to 3 at once (one per coin). Cash out one of them from My Bets | `/proof` shows ≥ 1 WON, ≥ 1 LOST_STOP and ≥ 1 CASHED_OUT. For each: returned amount within 1¢ of `stake + netPnl` from `curl -s https://perp-api.phoenix.trade/v1/users/<wallet>/positions`. **Liquidations = 0** |
| R10 | right after R9 | Replace the constructed settlement fixtures with real closes (dev task) | Give the agent the canary wallet and bet ids; it records the real positions into `apps/web/src/server/__fixtures__/settlements-BTC.json` (or per-coin files) and re-runs `pnpm --filter @before/web test` | Tests pass on recorded data |
| R11 | Dec 7 18:00 → Dec 8 12:00 | **Friends' bets** (15–30, eligible regions only, real funds, PLAN §2 step 10). Decide who funds them (Q-T2) | Send friends the URL (or a `/b/<code>` share link). They need Solana USDC + ~0.05 SOL; the ticket links the Jupiter SOL → USDC swap | `/proof` distinct-wallet count ≥ 10 (stretch 25). Write who funded them in the README |
| R12 | Dec 8 00:00–06:00 | Manual wallet tests | Solflare, Phantom, Backpack on desktop; Solflare and Phantom in-app browsers on a phone | Each: connect, attest, bet or simulated bet, cash out. Results in `submission/demo-checklist.md` |
| R13 | **Dec 8 06:00** | **Feature freeze.** Screen-record one WON (or LOST_STOP) settled card and one cash-out | OS screen recorder | Two recordings saved |

### Dec 8, 06:00–18:00: README, video, submission

| # | When | Step | How | Acceptance check |
|---|---|---|---|---|
| R14 | 06:00–09:00 | Fill the README `<TODO>`s | Vercel URL, `/proof`, Solscan links (WON, LOST_STOP, CASHED_OUT, Flight registration), Phase 0 findings, counts, who funded friends' bets | `grep -n "TODO" README.md` prints nothing |
| R15 | 09:00 | (Optional) GitHub repo for the "GitHub" link | Create it yourself and push; `.gitignore` already excludes `.env*`, `.data/`, `node_modules`, `.vercel/`. Check `git status` shows no `.env.local` | Repo public; README renders |
| R16 | 10:00–14:00 | **Record the 3-minute video** from an eligible country, no VPN | Script and shot list: `submission/video-script.md`. Re-quote every on-screen number at recording time | One file ≤ 3:00; every ticket shows both get-back amounts; settled examples labelled as team test bets |
| R17 | 14:00–15:00 | Upload the video | YouTube (unlisted) or Loom | Link plays in a private window |
| R18 | 15:00–16:00 | Final checks | `submission/demo-checklist.md` "Before submitting" section | All ticked |
| R19 | **16:00–18:00** | **Submit** | https://hackathons.solana.com/hackathons/perps-and-prediction-markets, answers in `submission/submission-form.md` | Confirmation shown or emailed; the 3 h buffer to 21:00 remains. Edits are allowed until the close |

## 5. What still depends on you

1. Flight builder registration (5 bps) and `FLIGHT_BUILDER_AUTHORITY`.
2. Helius (and optionally OrbitFlare) keys.
3. Supabase project + `db:migrate`; Vercel project, env vars and deploy; Vercel Pro **or** an external 1-minute scheduler.
4. `CRON_SECRET`, `BEFORE_ALT_ADDRESS`, `CANARY_WALLETS`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPPORT_URL`.
5. Funded test wallets, the Phase 0 tests T1–T9 and the path decision (A or C).
6. Canary bets (WON, LOST_STOP, CASHED_OUT) and then real-close fixtures in place of the constructed ones.
7. Friends' bets, and who funds them.
8. Manual wallet tests on desktop and mobile; counsel review of the draft Terms/Privacy/Risk pages.
9. The video, the GitHub repo (optional) and the submission itself.

## 6. Known open items

- **Griefing (confirmed, not fixed):** no route proves the caller owns the wallet, so anyone can create a PENDING bet for an attested, funded victim and block them on that coin for ≥ 90 s. Fix = a wallet session (signed cookie at attestation, required on `/api/bets`, `/close`, `/submit`) and a `SESSION_SECRET`. Needs your decision; acceptable for the hackathon window.
- Accepted risks: a user can sign a modified bet tx that keeps our memo (affects only their own money); rate limits are per server instance; client IP from `x-forwarded-for` (safe on Vercel); CSP allows inline scripts.
- Unverified until Phase 0: the bracket trigger lists in trader state, collateral at open, `netPnl` net of fees, preflight on re-sent txs, partial liquidation (Q7), real CU for a fresh wallet (the limit adapts by simulation either way).
- Dev only: the "Encountered a script tag…" console warning on an unknown `/b/<code>`; not present in the production build.
