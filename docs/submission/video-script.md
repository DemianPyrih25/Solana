# 3-minute pitch video: script and shot list

Source: PLAN §9. Target length 2:55–3:00 (self-imposed; the hackathon publishes no limit).

**Rules for every shot**
- Record from an **eligible country with no VPN** (Phoenix ToS §2.2–2.3). The real-bet shots must be genuine mainnet bets.
- **Re-quote every number at recording time.** The amounts below are PLAN §4.8 example A (SOL mark $62.03) and are placeholders. Read the numbers off the screen you are recording, never off this page.
- Every ticket on screen shows **both** amounts: "If $70 first: get back $X · If $58 first: get back $Y". The chance is labelled "from price distance". Fees and network costs are separate lines.
- Never say "no oracle". Say "no resolution oracle or dispute: Phoenix's mark price settles it".
- Never say leverage, long/short, margin, liquidation, perp or PnL on the main screens. Exception: the "Under the hood" shot (1:40), which is about the mechanism.
- Settled examples come from canary (team test) bets. Keep the "team test" label visible on `/proof`.
- Do not say "win $20". Say "get back about $22 if right, about $3.60 if wrong".

## Pre-production (Dec 8, before 10:00 UTC)

| Item | Ready? |
|---|---|
| Production URL loads, no "Mock data" badge anywhere | ☐ |
| Desktop browser: 1440×900 window, light theme (or dark, but keep it for the whole video), zoom 100%, no other extensions visible, bookmarks bar hidden | ☐ |
| Solflare (desktop extension) with the canary wallet, Before balance set up, ≥ $15 USDC and ≥ 0.05 SOL, **no open SOL bet** | ☐ |
| A second, already-onboarded "friend" wallet on a phone (Solflare in-app browser), funded, no open bet on the coin you will share | ☐ |
| One settled **WON** bet and one **CASHED_OUT** bet visible in My Bets / `/proof` (R13 recordings as a backup) | ☐ |
| Solscan tab with the bet you will open (fill in after placing it) | ☐ |
| A "5-minute up/down" card for the cold open: a mock-up drawn by you, no real competitor logo or name | ☐ |
| A simple price-path animation or slide for 0:15 (two horizontal lines, the formula) | ☐ |
| Microphone check, quiet room; record voice separately if easier | ☐ |

## Script

| Time | Shot (what is on screen) | Voice-over |
|---|---|---|
| 0:00–0:15 | **Cold open.** A generic "BTC up or down, next 5 minutes" card with a countdown timer. Hard cut to Before's landing hero: "Which comes first?" with the live SOL question card. | "Short crypto bets are the hottest prediction markets right now. But they're fixed windows, on a few coins, decided by a timer." |
| 0:15–0:35 | **The idea.** A price path between two horizontal lines, $70 and $58, current price $62. The formula appears: **Chance = (P0 − L) / (U − L)**. | "A perp position with a target and a stop *is* a prediction market. The chance is just the distance to the two prices. And Phoenix already has the liquidity on Solana's order book." |
| 0:35–1:00 | **First visit.** Click Connect → Solflare first in the list → approve. Attestation sheet: tick, sign the message. "Setting up your betting balance (one time)". | "First time, I connect my wallet and confirm I'm eligible: over 18, not in a restricted country. No trading words anywhere." |
| 1:00–1:40 | **The bet.** Market screen for SOL. Drag the target line up to $70 and the stop line down to $58; the chance and amounts update while dragging. Hold on the ticket: **"34% chance · Stake $10 · If $70 first: get back ~$21.79 · If $58 first: get back $3.58 · Worst case (price gaps past $58): $0 · Fees + est. funding ≈ $0.30"** and the network-cost line. Click Place bet → one Solflare approval → success card with fill price → click the Solscan link. | "Will SOL hit seventy dollars before fifty-eight? The chance comes from price distance. If seventy comes first I get back about twenty-two dollars. If fifty-eight comes first I get back about three-sixty. Fees and network costs are on their own lines. One signature opens an isolated Phoenix position with both exits attached, and I can't lose more than my stake." |
| 1:40–2:00 | **Under the hood.** Open the drawer: "1.52 SOL isolated position… target sells at $70; stop sells at $58… liquidation stays below $57.42". Then Solscan: Phoenix order, bracket, Flight wrapper, memo `before:v1:…`. | "Under the hood it's a real Phoenix order, sized so the stop always fires before liquidation, even after a funding spike. It carries a five-basis-point builder fee: that's our business. No pool and no resolution oracle: Phoenix's mark price settles it." |
| 2:00–2:25 | **Live and settled.** My Bets: tug-of-war bar ("62% of the way to $70"), live chance, "Cash out now $X" vs "Expected if you hold $Y". Cash out a small bet in one tap. Then the Settled tab: a **Won** card "your $… is in your Before balance". | "I can track it live, cash out any time at the live value, or let price settle it. When a bet settles, the money is back in my Before balance, ready for the next one." |
| 2:25–2:45 | **Share and take.** Share button → `/b/<code>` page with the OG card. Cut to a phone: the friend opens the link in Solflare, sees "Was 34% when 7xKX…9fQ2 bet; now 35%", places the same bet with one approval. Back on desktop: the new row appears on `/proof`. | "Any bet becomes a link. A friend takes the same bet in a few taps. Every row on this page is a real mainnet bet with its Solscan link." |
| 2:45–3:00 | **Close.** `/proof` with counts (bets, wallets, settled, liquidations 0). End card: Before logo, URL, "Built on Phoenix · Solana". | "Next: bet mode inside wallets, verified-human leaderboards and time-boxed bets. Before: bet on what happens first." |

Word count of the voice-over: about 330 words, which fits 3:00 at a calm pace with pauses for the UI.

## Shot list (recording order, not story order)

| # | Shot | Location | Length | Notes |
|---|---|---|---|---|
| S1 | Landing hero, slow scroll to the market grid and the real-bet strip | Desktop | 10 s | Make sure the feed shows real rows (no "Be the first bet today") |
| S2 | Connect → Solflare → attestation → setup | Desktop, **fresh** wallet or a second browser profile | 25 s | If the canary wallet is already attested, use a fresh funded wallet for this shot only |
| S3 | Market screen: drag both lines, the ticket updates live | Desktop | 20 s | Move slowly; pause 2 s on the final ticket so both amounts are readable |
| S4 | Place bet → Solflare approve → success card → Solscan | Desktop | 20 s | The real bet. Keep the Solscan tab ready |
| S5 | Drawer open; Solscan instruction list | Desktop | 15 s | Zoom in on the Phoenix and Flight program names and the memo |
| S6 | My Bets live card; cash out | Desktop | 15 s | Cash out a different small bet, not the one from S4, if you want S4 to keep running |
| S7 | Settled tab: a Won card | Desktop | 5 s | Canary bet; the "team test" label may show |
| S8 | Share page + OG card | Desktop | 8 s | Copy the link |
| S9 | Friend's phone takes the bet | Phone (screen recording) | 15 s | Pre-onboarded friend wallet, eligible country |
| S10 | `/proof` with the new row and the counts | Desktop | 10 s | Liquidations must read 0 |
| S11 | Cold-open timer card; formula slide; end card | Editor | 30 s | Made in the editor; no third-party logos |
| S12 (spare) | Simulation mode (set by a restricted-country visitor, e.g. a teammate's screen) | Any | 5 s | Only if time allows; shows the judge experience in the US/UK/CA |

## Edit

- Cut to the voice-over; speed up wallet pop-ups ×2 if needed, never the ticket.
- Captions on (many judges watch muted). Caption the ticket numbers exactly as on screen.
- Blur nothing that matters, but crop wallet balances you don't want public.
- Export 1080p, upload unlisted (YouTube) or Loom; test the link in a private window.
