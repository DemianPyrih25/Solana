# Demo checklist

PLAN §9 "show live": the quote updating while dragging, one real bet, one cash out, `/proof`, simulation mode.

## A. Environment (once, after the final deploy)

- [ ] `curl -sI https://<domain>/` → `content-security-policy`, `strict-transport-security`, `x-frame-options: DENY`.
- [ ] `curl -s https://<domain>/api/markets` → SOL, ETH, BTC with live marks.
- [ ] `curl -s https://<domain>/api/geo` from your network → `allowed: true` and your country.
- [ ] `curl -s -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/reconcile` → `{"ok":true,…,"store":"postgres"}`.
- [ ] Cron history (Vercel Cron Jobs or cron-job.org) shows a 200 every minute.
- [ ] No "Mock data" badge on any page (`NEXT_PUBLIC_USE_MOCKS` unset).
- [ ] Footer support link opens your Telegram/Discord (`NEXT_PUBLIC_SUPPORT_URL`).
- [ ] A share link pasted into X/Telegram shows the OG card (`NEXT_PUBLIC_SITE_URL` correct).

## B. Wallet matrix (R12, Dec 8 00:00–06:00 UTC)

Per cell: connect · attest · quote · place a bet (or a simulated bet) · cash out · settled card. Write ✓, ✗ (with the error text) or n/a.

| Wallet | Desktop Chrome | Mobile in-app browser | Notes |
|---|---|---|---|
| Solflare | | | listed first |
| Phantom | | | uses `signAndSendTransaction`; the bet shows "Checking your bet…" until the chain confirms it |
| Backpack | | n/a | |
| No wallet installed | install links + "No Solana wallet found" | "Open in Solflare / Phantom" links | |

## C. Live demo run-through (rehearse once before recording)

1. [ ] Landing: hero question card has a live chance; the real-bet strip shows real rows.
2. [ ] `/m/SOL`: drag the target and the stop; chance, both get-back amounts, fees + est. funding and median settle time update within ~1 s.
3. [ ] Ticket shows **both** amounts ("If $U first: get back $X · If $L first: get back $Y"), worst case $0, network-cost line, withdrawal-fee line.
4. [ ] "Under the hood" drawer opens and matches the ticket.
5. [ ] Place a $5–10 bet: exactly **one** wallet approval; success card shows the actual fill and recomputed amounts; Solscan link works and shows memo `before:v1:<id>`.
6. [ ] My Bets: tug-of-war bar, live chance, "Cash out now" and "Expected if you hold".
7. [ ] Cash out: one approval; the card ends as "Cashed out $X"; Before balance goes up by about X.
8. [ ] Settled tab: a WON and a LOST_STOP card with the returned amounts.
9. [ ] Share → `/b/<code>` shows "Was N% when … bet; now M%"; a friend can take it.
10. [ ] `/proof`: every real bet with a Solscan link; canary bets labelled "team test"; liquidations 0.
11. [ ] Simulation mode: someone in the US/UK/CA (or a dev build with `GEO_OVERRIDE_COUNTRY=US` locally) sees the banner, "Place simulated bet" and a simulated My Bets card. Never ask anyone to use a VPN.

## D. Failure plan during recording

| Problem | Do |
|---|---|
| "Chance changed to N%. Confirm?" | Confirm and keep recording; it shows the re-quote works |
| "Network busy" / blockhash expired | Retry once; if it repeats, switch to the backup clip from R13 |
| Phoenix down banner | Stop recording; check https://phoenix.trade; use backup clips for live shots |
| You already have a SOL bet open | Use ETH or BTC for the live bet, or cash out the SOL bet first |
| Wallet popup blocked / `-32002` | Close the open wallet window and click again |

## E. Before submitting (R18)

- [ ] `grep -n "TODO" README.md` prints nothing.
- [ ] README links work: live URL, `/proof`, video, Solscan links (WON, LOST_STOP, CASHED_OUT, Flight registration).
- [ ] Phase 0 findings table filled (README §6 and `tools/README.md` §6).
- [ ] `/proof` counts match the README (wallets, settled bets, liquidations = 0).
- [ ] README says who funded friends' bets and that canary bets are labelled.
- [ ] Video ≤ 3:00, plays in a private window, captions on.
- [ ] If you publish a GitHub repo: no `.env*` (other than `.env.example`), no keypair files, no `.data/` (`git status --ignored` to check).
- [ ] `submission/submission-form.md` answers pasted and re-read.
