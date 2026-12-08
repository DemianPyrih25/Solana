# DESIGN-PORT — porting design.pen (v3 Grain) to apps/web

The foundation is in place: tokens, type, grain backgrounds, chrome, primitives and art. Screen agents build pages **only**
from these pieces. Source of truth: `design/design.pen` (read-only). Exports: `design/export/light|dark/<screenId>.png`
(re-exported 2026-12-07 at scale 1 after the **daily-use typography pass** and the new **"Why X%?" explainer** screens; frames
taller than 8192 px are downscaled, so Export sub-sections into `design/export/sections/<area>/` for detail).

**Daily-use rules (binding, from the updated design):** readability beats showiness. Inter (not Inter Tight) for all UI text;
Newsreader only for hero figures, page/section titles and market questions; Geist Mono only for hashes, links, formulas,
keyboard keys and chart chips/axes. Nothing under 12 px except 11 px chart mono (and the 10 px mobile tab labels). Labels are
sentence case (no uppercase mono kickers) except the marketing `.overline`. Every payout shows **If right** and **If wrong**.
Vocabulary: Target/Floor, "If right / If wrong", "Live price" (not "Phoenix mark"), "How odds work" (not "Fair odds"), "Other
levels", "Your stats", "Top players / Player / Best bet", presets "Coin flip ±3% · Tight · Wide · Custom", true minus "−".

## 1. Screen → route map

| Screen (light / dark id) | Route | Header | Notes |
|---|---|---|---|
| 01 Home `yEqFK` / `A27xF`, 01b Home Motion `z6kqFW` | `/` | marketing (`overlay` over the hero) | 01b = keyframes for the hero bet-card sequence |
| 02a/b/c Intro `RczGA` `DfHC4` `sMwSH` | `/intro` (steps via `?step=` or sub-state) | **none** (screen has its own Top Bar + logo) | **route not created yet** |
| 03a Sign up `I83Se`, 03b Profile `pFEhd`, 03c Add funds `fFRAp`, 03d Ready `xpzqW` | `/start` (steps) | **none**; `<Stepper current={0..3}>` | **route not created yet**. 03a–c: 480 px shader panel left + content right (16 px frame inset) |
| 04 Markets `xiIGo` / `fsGnL` | `/markets` | app (shell, 64 px) | search submits `/markets?q=` (read it). Order: header "Markets" + summary + KPIs → Your open bets (light card) → All markets (64 px rows, "If right $X · If wrong −$10", per-row "Bet") → featured market |
| 05 Market & Bet `zFaZy`, 06 Confirm `FotPn`, 07 Placed `p3r0d6` | `/m/[symbol]` (06 = modal, 07 = post-sign state) | app | body padding 28/32, column 952 + ticket 400, gap 24 |
| 08 My Bets `APVZW` / `bQiZV`, 14 Empty `yhjCG` / `jTUMI` | `/bets` | app | header "My bets" + one summary line, KPI tiles Inter 24 |
| 09 Bet Detail `e6zVLE` / `Bp1SA` | `/bets/[id]` | app | question 40, cash-out value is the 48 hero figure, "Why 53.7% now?" |
| 10 Leaderboard `VHh9f` / `keW1L` | `/leaderboard` | app | plain "Leaderboard" title, P&L in Inter |
| 11 Profile & Wallet `vqvKC` / `d7awaA` | `/profile` | app | header "Profile" + Solflare/member summary line, stats Inter 24 |
| **17 Why — Modal** `hoyVE` / `AUr8v`, **17 Why — Animation Spec** `m4cHEu` / `k5ikD`, **M11 Why — Sheet** `zvcv5` | modal over the current screen (no route; optional deep link `?why=1`) | — | opened by every `WhyChanceButton` / "Why X%?" chip — see §9 |
| 12 Bet Won `X1pZRS` | `/bets/[id]` settled-won state | app | Touch Hero 1440×360 shader |
| 13 Loading states `WocEf` | loading.tsx / skeletons of 05 + error states | app | |
| 16/16b OG | `api/og` | — | |
| Mobile M0 Splash `JpCgW`, M1 Cover `VZupw`, M2 Sign up `ON4nE`, M3 Markets `egGbx`, M4 Bet `J2kSE4`, M5 Confirm `M12RPs`, M6 Placed `OoIKe`, M7 My bets `GrypH`, M8 Cash out `AuSuc`, M9 Won `y1f2M`, M10 Empty `xzpTQ`, M11 Why `zvcv5` | same routes < md | app screens: **no top header**, `MobileTabBar` floats; page title in content | check with `/dev/viewport?path=<route>&w=390&h=844` |
| (not in mockup) `/faq`, `/terms`, `/privacy`, `/risk`, `/proof`, `/stats`, `/b/[code]`, 404, geo banner, wallet errors | as is | marketing | open with `<PageBand>` (grain title band), body on canvas |

Header variant is automatic (Header.tsx `variantFor`): `/markets`, `/m/*`, `/bets*`, `/leaderboard`, `/profile` → **app** (the
unified App Shell nmG1W on every app screen 04–14 — the old pill bar UFWvJ is retired; `variant="app-pills"` is an alias of app);
else marketing. Pages just render `<Header />` (+ `variant` to override). `/intro` and `/start` must NOT render `<Header />`.

- **App shell (nmG1W):** 64 px (63 + 1 px hairline), canvas, 32 px padding. Left: logo (app tone), 48 px, nav "Markets · My bets
  [count] · Leaderboard" Inter 14, 30 px apart, active 500 ink, others 400 ink-2; count badge = ink pill Inter 12/600 on-ink
  (themed). Right, 10 px apart: search 300 × 38 (card, line hairline, r10, "Search markets" Inter 14 ink-3, `⌘K` mono 12 ink-3
  in a 5 px line-2 box; ⌘K / Ctrl+K / "/" focus it), alerts 38 circle (clay dot), theme toggle (not in mockup), wallet pill
  (28 ink disc · balance Inter 14/500 · 1 px divider · address mono 12 ink-2 · chevron ink-3) or "Connect wallet" (`btn-compact`).
- **Marketing nav (hopxH):** 26 × 56 padding (97 px), links "Markets · How it works · How odds work · Leaderboard" Inter 14
  ink-2, 34 px apart; "Sign in" Inter 14 ink + "Get started" (kSiwr, 45 px).
- **Footer (FBly7):** tagline "Price-race markets on Solana, settled by Phoenix." (Inter 14 ink-3); column heads Inter 13/600 ink;
  links Inter 14 ink-2 ("How odds work" in Learn); disclaimer 12/1.6 ink-3; status chip 12/500 ink-2 + 12 ink-3.

## 2. Tokens

- Colours: `src/lib/theme.ts` (source) mirrored into `globals.css` (`:root`, `[data-theme=dark]`, prefers-color-scheme). A test
  enforces parity. Tailwind: `bg-canvas bg-card bg-raised bg-night bg-glass bg-glass-2 text-ink text-ink-2 text-ink-3 text-up
  text-down text-up-text text-down-text text-on-ink text-on-night border-line border-line-2 bg-ink-a1…` (all `--c-*` →
  `--color-*`). Never hex in pages.
- Daily-use contrast: `ink-3` is now **#6B6A64** light / **#9A9892** dark. New **`up-text` #45705A / #8DB89A** and **`down-text`
  #9E543A / #E0937A** — use them for sage/clay **text under 18 px** (payout lines, % changes, range labels, chart captions);
  `up`/`down` stay for fills, lines, big serif figures and text ≥ 18 px. Muted text sitting on grain uses ink-2, not ink-3.
- Shadows (themed): `shadow-float pill handle tooltip crosshair segment tab popover modal preview sheet share tabbar chip`.
- Radii: `rounded-xs 4 · sm 6 · md 8 · field 10 · btn 12 · card 14 · float 16`; pills `rounded-full`; modal 18 → `rounded-[18px]`.
- Fonts: `font-serif` Newsreader, `font-sans` **Inter** (`--font-inter`, next/font; was Inter Tight), `font-mono` Geist Mono.
  pen letterSpacing is px → use em or px exactly. Figures: add `.num` (tabular + `"tnum","cv11"`) to every live number set in
  Inter — pen cannot express these settings, so they are a site-only rule.

## 3. Type scale (globals.css; fluid ones clamp between 390 and 1440 px)

> **App typography pass (Dec 8, supersedes the font notes below for the app).** In the app (/markets, /m, /bets, /profile,
> /leaderboard, /proof, /start, sheets and modals) every title and question is **Inter** (display classes and `font-display`
> → Inter 500; `before-word` → Inter 400 ink-2) and every price, percentage and dollar amount is **Geist Mono, tabular**:
> `.num` on the element holding the figure, the figure classes (`t-num*`, `t-stat`, `t-kpi`, `t-amount`, `t-figure`, `t-payout b`),
> and `<Nums>` (components/ui/Nums.tsx) for figures inside copy. Newsreader is reserved for the logo wordmark (`font-serif`) and
> the marketing pages, which opt back in with **`.type-landing`** on their root ("/" and /intro): there the display classes,
> `font-display`, hero figures and `before-word` render exactly as specified below, and `.num` only adds tabular figures.
> Shared display lines use `.fig` for their prices (mono in the app, untouched serif on the landing); shared copy whose
> figures are split out by `<Nums>` carries `.num-copy` (keeps the old tabular + cv11 run on the landing). App mono figures are
> tracked −0.03em so copy wraps where it did; app titles that would gain a line are sized down (PageBand t-h1 34 → 52, etc.).

Serif (Newsreader 400) — heroes, titles, questions, the chance:

| Class | Size (mobile → desktop) / line-height | Use |
|---|---|---|
| `t-display` | 54 → 104 / 1.02 → 0.94, −0.0385em | home hero |
| `t-display-2` / `t-display-3` | 44 → 84 / 40 → 72 | intro + section heroes, closing |
| `t-h1` / `t-h2` / `t-h3` | 40 → 64 / 36 → 56 / 34 → 44 | marketing section heads, onboarding titles |
| **`t-page`** | 32 / 1.15, −0.48 px | **app page titles** "Markets", "My bets", "Leaderboard", "Profile" |
| `t-h4` 36, `t-title-l` 32/1.12, `t-title` 28, `t-title-s` 24, `t-title-xs` 22 | fixed | card/modal titles ("Why 31.9%?" 28/1.15, "All markets" 30, "Your open bets" 22, "Why it’s 31.9%" 24/1.2) |
| `t-num-xl` 60, `t-num-l` 44, `t-num-m` 34, `t-num` 28, `t-stat` 26, `t-num-s` 22 | serif tabular | hero figures only: the chance (26 in the Bet Card, 48 in the explainer counter, 34 on M4), 09 cash-out value 48 |
| `before-word` | italic **400 ink-2** (was 300 ink-3) | "before" in serif questions ≥ 20 px |
| **`before-word-ui`** | Inter roman 400 ink-2 | "before" inside Inter text < 20 px ("Chance SOL hits $70 before $58") |

Sans (Inter) — everything else:

| Class | Spec | Use |
|---|---|---|
| `t-lead` 17/1.55 ink-2 · `t-body` 15/1.55 · `t-body-sm` 14 · `t-small` 13 · `t-caption` 12 | | body copy; app summary line = `t-body text-ink-2` |
| `t-ui` | 14/500 | nav, buttons, list titles |
| **`t-stat-label`** | 13/500 ink-2 | label above a value: "Chance", "Stake", "If right", "If wrong", "In play", "At stake" |
| **`t-label`** (and the old `label-mono`/`t-kicker` aliases) | 12/500, +0.01em, ink-3, **sentence case** | table heads, "Portfolio · Dec 6, 2026", figure captions, menu kickers |
| **`overline`** | 11/600, +0.08em, UPPERCASE, ink-3 | marketing screens only ("BEFORE YOU BET", "STATUS") |
| `eyebrow` | 14 ink-3 | marketing section eyebrow; hero eyebrow is 13/500 ink-2 |
| **`t-kpi`** | 24/500, lh 1.2 (1 in the Markets summary), −0.01em, tnum cv11 | KPI values (Markets summary, My bets tiles, Profile stats) |
| **`t-amount`** | 20/500/1.3, −0.01em | Bet Card amounts: Stake, If right (up), If wrong (down) |
| **`t-figure`** | 16/600/1.3 | table chance "31.9%", settled P&L, explainer footer If right / If wrong |
| **`t-payout`** | 12 ink-3, values `<b>` 500 in `text-up-text` / `text-down-text` | "If right **$31.33** · If wrong **−$10**" in rows/cards |

Mono (Geist Mono) — hashes, links, formulas, keys, chart chips/axes only: `t-mono` 13 (formulas) · `t-mono-sm` 12 (addresses,
⌘K) · `t-mono-xs` 11 (chart axes, level handles, "simulated time →") · `t-mono-2xs` 10 (legacy; avoid). `level-handle` stays mono
11/500 +0.5 px caps. `live-chip` is now **Inter 12 ink** ("● SOL $61.83 · live price"). `count-badge` Inter 12/600. `kbd` mono 12 ink-3.

Buttons: `.btn` default is now **45 px** (kSiwr padding 14/22, Inter 14/500); `btn-lg` 48 (15 px, hero/page CTAs); `btn-xl` 56
(mobile); `btn-sm` 32 (row "Bet": ink for the hovered/first row, line-2 outline otherwise); `btn-compact` 38 (header);
`btn-block` 46 (card CTA, r12). Tap targets ≥ 44 px (Why button, "Skip intro" hit area).

## 4. Layout conventions

- `.page` = max 1440, gutters 20 → 56 (md) — marketing pages. App screens 04–14 now share one frame: content 1376 wide with 32 px
  side padding (04 body padding 40/32/72/32, gap 24). `.page-app` = 20 → 32 px gutters. (The spec's 1280 max width is not applied
  at the 1440 canvas; keep 1376 there.)
- `.section` 72 → 128 px vertical, `.section-sm` 64 → 112.
- Bands: `.band-canvas`, `.band-paper` (c-card + hairlines; home "Markets", "Share"), `.band-night` (c-night; home "Fair odds",
  04 Open Bets Strip, 08 sticky bar). Inside night use `text-on-night`, `text-on-night-2`, `btn-paper`.
- Surfaces: `.card` (14 px, line), `.float-card` (glass + blur 24 + shadow-float: bet cards over grain), `.glass`.
- Controls: `.btn` + `btn-primary|secondary|glass|paper|ghost`, `btn-sm|lg|xl`, `btn-block` (card CTA), `btn-icon`; `.chip`
  (selected via `aria-pressed`/`aria-current`), `.segmented`, `.field`/`.field-lg`, `.kbd`, `.count-badge`, `.live-chip`,
  `.level-handle[data-level]`. Components: see `src/components/ui/README.md` and `src/components/chrome/README.md`.
- Images: `<Art name="placed" alt=… />` (`src/lib/art.ts`): empty, placed, connect, badge, share, keys, stake, ladder,
  horizonLetter. `.art-img` dims to 0.85 in dark automatically (mockup rule).

## 5. Backgrounds — the "not flat" rule

The mockup canvas itself is flat (`--c-canvas`). Texture comes from **shader fills**, and every one is in the registry
`src/lib/grain-fills.ts` (105 keys incl. `ui.whyThumb`, `why.pathsHero`, `why.sheetPathsHero`; exact pen.dev uniforms for light and dark). Use them exactly where the screen has them:

```tsx
<section className="relative isolate"><Grain fill="home.hero" layer />…</section>   // section background
<Grain fill="markets.featuredMarket" className="p-8">…</Grain>                        // box with content
<Grain fill="bets.liveChanceBar1" uniforms={{ u_chance: bet.chance }} />              // live data
<div style={{ background: chanceOverlay(0.42) }} />                                   // tug-bar overlay
```

- `layer` = absolute, inset 0, z −1: the parent needs `relative isolate`. Radius defaults to the node's radius.
- Live data goes through `uniforms` (u_target / u_floor / u_now in 0–1 of the field height, u_chance, u_touchX…). Map prices to
  0–1 the same way the chart does, so the drawn levels line up with the chart's lines.
- Performance is built in: one shared WebGL context (pool), DPR ≤ 1.5, 30 fps, paused offscreen/hidden tab, a still frame under
  reduced motion, posters (`public/art/posters/<fill>-<theme>.webp`, 53 fills ≥ 40 000 px²) under the canvas until the first frame.
  Regenerate posters after changing uniforms: open `/dev/posters` (dev only) and wait for DONE.
- Browse every fill live: `/dev/grain`.
- Mobile/library fills borrow dark values from the nearest desktop analog (`darkFrom`).
- Dark-only fills: `f0vHO` "Levels Live Image" on 07 (an image in light, a shader in dark) and `c00Ms4` (email horizon band).
- Pages without a mockup (FAQ, legal, proof, stats, 404, geo-blocked): start with
  `<PageBand eyebrow title intro>` (contour field + radial canvas shade, `home.closingField`), then content on the canvas.
  Optional `.band-paper` sections to break long pages.

## 6. Allowed deviations (and nothing else)

- Live numbers: show **If right** and **If wrong** (engine amounts), with fees on a separate line.
- Charts: crisp TradingView-style lines (no grain on the line itself).
- Product needs the mockup lacks (wallet errors, geo banner, /proof, /faq, legal, 404) in the same language.
- Keep: real data, wallet flows, theme toggle + wave transition (toggle sits left of the header actions, out of flow, so nav
  positions match the mockup), ticker marquee, a11y (focus rings, labels), reduced motion.
- Footer links that point at anchors that don't exist yet: `/terms#restricted-regions`, `/faq#fees` (add those ids).

## 7. Checking your screen

- The dev server runs on :3000 (do not start another). Desktop: `/dev/viewport?path=/markets&w=1440&h=900` (frame at 0,0).
  Mobile: `&w=390&h=844`. Theme: header toggle, or `localStorage['before-theme']='dark'` + reload.
- Compare against `design/export/light|dark/<id>.png` at 1440 px wide (mobile screens 390 px).
- Gate: `pnpm --filter @before/web typecheck && pnpm --filter @before/web lint && pnpm --filter @before/web test`.

## 8. Per-screen grain fills (key — shader size radius — location — light uniforms)

Colours are omitted (the registry has them for both themes); `u_grain`, `u_speed` are as in the mockup.

**01 Home** (`yEqFK`)

- `home.hero` — field 1440×920 — Hero — floor 0.179, grain 0.07, now 0.7, showLine 0, start 0, target 0.415
- `home.stepVisualLevels` — field 300×168 r6 — Steps › Step 1 › Step Visual — Levels — floor 0.273, grain 0.07, now 0.78, showLine 0, start 0, target 0.818
- `home.stepVisualPaths` — paths 268×168 r6 — Steps › Step 2 › Step Visual — Paths — chance 0.319, cycle 16, floor 0.22, grain 0.07, nowX 0.22, paths 44, t0 4, target 0.8, vol 0.13
- `home.stepVisualDepth` — depth 268×168 r6 — Steps › Step 3 › Step Visual — Depth — density 1, depth 0.6, grain 0.07, spread 5, ticks 1
- `home.stepVisualTouch` — touch 300×168 r6 — Steps › Step 4 › Step Visual — Touch — floor 0.24, freeze -1, grain 0.07, offset 6.9, ripple 1, target 0.74, touchX 0.62
- `home.pathsVisual` — paths 672×176 r10 — Odds Copy › Fig 2 — Paths › Paths Visual — chance 0.319, cycle 16, floor 0.22, grain 0.06, nowX 0.16, paths 44, t0 6, target 0.8, vol 0.13
- `home.oddsDiagram` — field 560×560 r10 — Fair Odds › Fig 1 — Real chart › Odds Diagram — floor 0.346, grain 0.06, now 0.7, showLine 0, start 0, target 0.782
- `home.oddsBar` — tug 377×10 r5 — SOL Market › Market Odds › Odds Bar (Tug) — chance 0.319, drift 0.015, grain 0.04, showDot 0, tint 2, vertical 1
- `home.oddsBar2` — tug 377×10 r5 — BTC Market › Market Odds › Odds Bar (Tug) — chance 0.41, drift 0.015, grain 0.04, showDot 0, tint 2, vertical 1
- `home.oddsBar3` — tug 377×10 r5 — ETH Market › Market Odds › Odds Bar (Tug) — chance 0.36, drift 0.015, grain 0.04, showDot 0, tint 2, vertical 1
- `home.oddsBar4` — tug 377×10 r5 — SUI Market › Market Odds › Odds Bar (Tug) — chance 0.288, drift 0.015, grain 0.04, showDot 0, tint 2, vertical 1
- `home.oddsBar5` — tug 377×10 r5 — HYPE Market › Market Odds › Odds Bar (Tug) — chance 0.289, drift 0.015, grain 0.04, showDot 0, tint 2, vertical 1
- `home.oddsBar6` — tug 377×10 r5 — JUP Market › Market Odds › Odds Bar (Tug) — chance 0.264, drift 0.015, grain 0.04, showDot 0, tint 2, vertical 1
- `home.depthVisual` — depth 1328×420 r10 — Phoenix Liquidity › Depth Visual — density 1, depth 0.7, grain 0.07, spread 6, ticks 1
- `home.pulseImage` — mark 560×260 r16 — Live Proof › Live Header › Pulse Image (G9BVkm) — contours 1, grain 0.07, offset 5, size 0.3
- `home.closingField` — contour 1440×720 — Closing › Closing Field (live) — grain 0.05, lines 22, scale 1.4
- `home.footerMark` — mark 60×60 r12 — Footer Top › Footer Brand Row › Footer Mark (live) — contours 1, grain 0.06, offset 0, size 0.3

**01b Home Motion** (`z6kqFW`)

- `homeMotion.levelFieldStage` — field 317×176 r8 — Keyframes › Keyframe 1 › Level Field Stage — floor 0.191, grain 0.07, now 0.7, showLine 0, start 1.2, target 0.427
- `homeMotion.levelFieldStage2` — field 317×176 r8 — Keyframes › Keyframe 2 › Level Field Stage — floor 0.191, grain 0.07, now 0.7, showLine 0, start 1.2, target 0.427
- `homeMotion.levelFieldStage3` — field 317×176 r8 — Keyframes › Keyframe 3 › Level Field Stage — floor 0.191, grain 0.07, now 0.7, showLine 0, start 1.2, target 0.427
- `homeMotion.levelFieldStage4` — field 317×176 r8 — Keyframes › Keyframe 4 › Level Field Stage — floor 0.191, grain 0.07, now 0.7, showLine 0, start 0, target 0.427

**02a Intro** (`RczGA`)

- `intro1.levelField` — field 790×868 r8 — Level Field — floor 0.363, grain 0.07, now 0.7, showLine 0, start 0, target 0.703

**02b Intro** (`DfHC4`)

- `intro2.levelField` — field 790×868 r8 — Level Field — floor 0.193, grain 0.07, now 0.7, showLine 0, start 0.721, target 0.419
- `intro2.touchInset` — touch 434×116 r10 — Intro Body › Settled Card › Touch Inset — floor 0.2, freeze 6.8, grain 0.06, offset 6.9, ripple 1, target 0.66, touchX 0.7

**02c Intro** (`sMwSH`)

- `intro3.twoTidesField` — two-tides 790×868 r8 — Two Tides Field — grain 0.18, size 0.42

**03a Sign up** (`I83Se`)

- `signup.contourPanel` — contour 480×868 r8 — Contour Panel — grain 0.05, lines 22, scale 1.4

**03b Profile** (`pFEhd`)

- `profileSetup.twoTidesPanel` — two-tides 480×868 r8 — Two Tides Panel — grain 0.18, size 0.42
- `profileSetup.blinkAvatar` — field 30×30 — Blink Preview Card › Blink Head › Blink Avatar — floor 0.3, grain 0.07, now 0.75, showLine 0, start 0, target 0.7
- `profileSetup.blinkLevelField` — field 340×132 — Two Tides Panel › Blink Preview Card › Blink Level Field — floor 0.261, grain 0.07, now 0.8, showLine 0, start 0, target 0.783
- `profileSetup.avatarContour` — contour 54×54 r999 — Avatar Row › Avatar Option — Contour › Avatar — Contour — grain 0.05, lines 11, scale 2.2
- `profileSetup.avatarLevelField` — field 54×54 r999 — Avatar Row › Avatar Option — Level Field › Avatar — Level Field — floor 0.3, grain 0.07, now 0.75, showLine 0, start 0, target 0.7
- `profileSetup.avatarTwoTides` — two-tides 54×54 r999 — Avatar Row › Avatar Option — Two Tides › Avatar — Two Tides — grain 0.3, size 0.34
- `profileSetup.avatarDotMatrix` — dot-matrix 54×54 r999 — Avatar Row › Avatar Option — Dot Matrix › Avatar — Dot Matrix — cell 5, floor 0.3, now 0.72, target 0.7
- `profileSetup.avatarContourSage` — contour 54×54 r999 — Avatar Row › Avatar Option — Contour Sage › Avatar — Contour Sage — grain 0.05, lines 10, scale 2.2
- `profileSetup.avatarTidesClay` — two-tides 54×54 r999 — Avatar Row › Avatar Option — Tides Clay › Avatar — Tides Clay — grain 0.25, size 0.5

**03c Add funds** (`fFRAp`)

- `addFunds.contourPanel` — contour 480×868 r8 — Contour Panel — grain 0.05, lines 13, scale 1.9

**03d Ready** (`xpzqW`)

- `ready.screen` — field 1440×900 — whole screen — floor 0.203, grain 0.07, now 0.7, showLine 0, start 0, target 0.408

**04 Markets** (`xiIGo`)

- `markets.featuredMarket` — field 1360×440 r14 — Markets Body › Featured Market — floor 0.343, grain 0.07, now 0.7, showLine 0, start 0.46, target 0.72

**05 Market & Bet** (`zFaZy`)

- `market.priceChartLevelField` — field 952×640 r14 — Market Body › Market Column › Price Chart — Level Field — floor 0.344, grain 0.06, now 0.7, showLine 0, start 0, target 0.719
- `market.whyChancePaths` — paths 196×88 r8 — Bet Ticket › Chance Block › Why Chance — Paths — chance 0.319, cycle 14, floor 0.14, grain 0.06, nowX 0.12, paths 36, t0 5, target 0.7, vol 0.16
- `market.phoenixDepth` — depth 324×56 r6 — Bet Ticket › Under The Hood › Phoenix Depth — density 1.1, depth 0.62, grain 0.06, spread 4, ticks 1

**06 Confirm** (`FotPn`)

- `confirm.priceChartLevelField` — field 952×640 r14 — Market Body › Market Column › Price Chart — Level Field — floor 0.344, grain 0.06, now 0.7, showLine 0, start 0, target 0.719
- `confirm.whyChancePaths` — paths 196×88 r8 — Bet Ticket › Chance Block › Why Chance — Paths — chance 0.319, cycle 14, floor 0.14, grain 0.06, nowX 0.12, paths 36, t0 5, target 0.7, vol 0.16
- `confirm.phoenixDepth` — depth 324×56 r6 — Bet Ticket › Under The Hood › Phoenix Depth — density 1.1, depth 0.62, grain 0.06, spread 4, ticks 1
- `confirm.underTheHoodLegs` — depth 432×256 r12 — Confirm Modal › Modal Body › Under the Hood Legs — density 0.8, depth 0.5, grain 0.03, spread 6, ticks 0
- `confirm.pendingMark` — mark 76×76 r8 — Step Text › Signature Pending › Pending Mark — contours 1, grain 0.07, offset 2, size 0.26

**08 My Bets** (`APVZW`)

- `bets.liveChanceBar` — tug 128×10 r2 — BTC Bet Row › Chance Col › Live Chance Bar — chance 0.703, drift 0.01, grain 0.04, showDot 0, tint 2, vertical 1
- `bets.liveChanceBar2` — tug 128×10 r2 — ETH Bet Row › Chance Col › Live Chance Bar — chance 0.36, drift 0.01, grain 0.04, showDot 0, tint 2, vertical 1
- `bets.liveChanceBar3` — tug 128×10 r2 — SOL Bet Row › Chance Col › Live Chance Bar — chance 0.537, drift 0.01, grain 0.04, showDot 0, tint 2, vertical 1
- `bets.settleThumbTargetTouched` — touch 64×34 r4 — SOL Won Settled Row › Settled Question Col › Settle Thumb · Target touched — floor 0.22, freeze 6.25, grain 0.05, offset 6.9, ripple 0.9, target 0.74, touchX 0.6
- `bets.settleThumbFloorTouched` — touch 64×34 r4 — ETH Lost Settled Row › Settled Question Col › Settle Thumb · Floor touched — floor 0.22, freeze 6.25, grain 0.05, offset 6.9, ripple 0.9, target 0.74, touchX 0.6
- `bets.settleThumbCashedOutAt192` — tug 64×34 r4 — SOL Cashed Out Settled Row › Settled Question Col › Settle Thumb · Cashed out at 19.2% — chance 0.192, drift 0, grain 0.05, showDot 1, tint 2, vertical 0
- `bets.settleThumbTargetTouched2` — touch 64×34 r4 — SUI Won Settled Row › Settled Question Col › Settle Thumb · Target touched — floor 0.22, freeze 6.25, grain 0.05, offset 6.9, ripple 0.9, target 0.74, touchX 0.6

**09 Bet Detail** (`e6zVLE`)

- `betDetail.levelField` — field 748×360 r8 — Chart Card › Chart › Level Field — floor 0.3, grain 0.07, now 0.67, showLine 0, start 0, target 0.9
- `betDetail.fromHerePaths` — paths 247×360 — Chart › Level Field › From Here — Paths — chance 0.537, cycle 16, floor 0.3, grain 0.07, nowX 0.02, paths 40, t0 7, target 0.9, vol 0.12
- `betDetail.liveChanceTug` — tug 372×60 r8 — Value Card › Tug of War › Live Chance Tug — chance 0.537, drift 0.02, grain 0.06, showDot 1, tint 2, vertical 1

**10 Leaderboard** (`VHh9f`)

- `leaderboard.contourField` — contour 429×380 — Podium › Podium 2 › Contour Field — grain 0.05, lines 22, scale 1.4
- `leaderboard.levelField` — field 429×440 — Podium › Podium 1 › Level Field — floor 0.526, grain 0.07, now 0.7, showLine 0, start 0, target 0.769
- `leaderboard.twoTidesField` — two-tides 429×340 — Podium › Podium 3 › Two Tides Field — grain 0.18, size 0.42
- `leaderboard.avatarGrain1` — contour 30×30 r15 — Row 4 › Caller Cell › Avatar — Grain 1 — grain 0.05, lines 10, scale 2.2
- `leaderboard.avatarGrain2` — two-tides 30×30 r15 — Row 5 › Caller Cell › Avatar — Grain 2 — grain 0.25, size 0.5
- `leaderboard.avatarGrain3` — contour 30×30 r15 — Row 6 › Caller Cell › Avatar — Grain 3 — grain 0.05, lines 11, scale 2.2
- `leaderboard.avatarGrain4` — two-tides 30×30 r15 — Row 7 › Caller Cell › Avatar — Grain 4 — grain 0.3, size 0.34
- `leaderboard.avatarGrain5` — field 30×30 r15 — Row 8 › Caller Cell › Avatar — Grain 5 — floor 0.3, grain 0.07, now 0.75, showLine 0, start 0, target 0.7
- `leaderboard.avatarGrain12` — contour 30×30 r15 — Row 9 › Caller Cell › Avatar — Grain 1 — grain 0.05, lines 10, scale 2.2
- `leaderboard.avatarGrain22` — two-tides 30×30 r15 — Row 10 › Caller Cell › Avatar — Grain 2 — grain 0.25, size 0.5
- `leaderboard.steadyHandArt` — tug 48×48 r8 — Your Marks Card › Steady Hand Mark Row › Steady Hand Art — chance 0.577, drift 0.02, grain 0.06, showDot 1, tint 2, vertical 0
- `leaderboard.nextMarkArt` — mark 48×48 r8 — Your Marks Card › Next Mark Mark Row › Next Mark Art — contours 1, grain 0.06, offset 2, size 0.34
- `leaderboard.podiumImage` — dot-matrix 400×300 — Body › Podium & Marks Band › Podium Image (pLKA5) — cell 9, floor 0.22, now 0.78, target 0.78

**11 Profile** (`vqvKC`)

- `profile.walletCard` — two-tides 440×356 r14 — Body › Top Row › Wallet Card — grain 0.18, size 0.42
- `profile.inviteImage` — two-tides 340×330 — Left Column › Referral Card › Invite Image (z9ghmE) — grain 0.18, size 0.46
- `profile.horizonBand` — horizon 420×92 — Settings Column › Price Alerts Card › Horizon Band — band 0.42, dotX 0.72, grain 0.06, stipple 1, t0 4, tint 1, wave 0.012

**M1 Cover** (`VZupw`)

- `mCover.levelField` — field 390×844 — Level Field — floor 0.613, grain 0.07, now 0.8, showLine 0, start 0, target 0.788

**M2 Sign up** (`ON4nE`)

- `mSignup.contourHeader` — contour 350×168 r8 — Sign up Content › Contour Header — grain 0.05, lines 22, scale 1.4

**M3 Markets** (`egGbx`)

- `mMarkets.levelField` — field 350×150 — Markets Content › Featured Card › Level Field — floor 0.243, grain 0.07, now 0.86, showLine 0, start 0, target 0.73

**M4 Bet** (`J2kSE4`)

- `mBet.levelField` — field 350×196 r10 — Bet Content › Chart Block › Level Field — floor 0.271, grain 0.07, now 0.74, showLine 0, start 0, target 0.771
- `mBet.pathsFirstTouch` — paths 226×50 r10 — Bet Content › Why Chance Strip › Paths — first touch — chance 0.319, floor 0.22, grain 0.07, nowX 0.18, paths 40, t0 9, target 0.8, vol 0.18

**M5 Confirm** (`M12RPs`)

- `mConfirm.levelField` — field 350×196 r10 — Bet Content › Chart Block › Level Field — floor 0.273, grain 0.07, now 0.72, showLine 0, start 0, target 0.818

**M7 My bets** (`GrypH`)

- `mBets.liveChanceTug` — tug 314×22 r6 — My bets Content › SOL Bet › Live Chance Tug — chance 0.537, drift 0.03, grain 0.07, showDot 1, tint 1.8, vertical 1
- `mBets.liveChanceTug2` — tug 314×22 r6 — My bets Content › BTC Bet › Live Chance Tug — chance 0.703, drift 0.03, grain 0.07, showDot 1, tint 1.8, vertical 1
- `mBets.liveChanceTug3` — tug 314×22 r6 — My bets Content › ETH Bet › Live Chance Tug — chance 0.36, drift 0.03, grain 0.07, showDot 1, tint 1.8, vertical 1

**M8 Cash out** (`AuSuc`)

- `mCashOut.liveChanceTug` — tug 350×44 r8 — Cash out Sheet › Progress › Live Chance Tug — chance 0.537, drift 0.015, grain 0.07, showDot 1, tint 2, vertical 1

**Grain Library** (`cRfMU`)

- `library.pathsFirstTouch` — paths 508×340 r10 — Row 1 › Tile — Paths — first touch › Paths — first touch — chance 0.319, cycle 16, floor 0.33, grain 0.07, nowX 0.3, paths 44, t0 0, target 0.75, vol 0.13
- `library.touchSettlement` — touch 508×340 r10 — Row 1 › Tile — Touch — settlement › Touch — settlement — floor 0.24, freeze -1, grain 0.07, offset 6.9, ripple 1, target 0.72, touchX 0.62
- `library.depthPhoenixBook` — depth 508×340 r10 — Row 1 › Tile — Depth — Phoenix book › Depth — Phoenix book — density 1, depth 0.6, grain 0.07, spread 5, ticks 1
- `library.tugLiveChance` — tug 508×340 r10 — Row 2 › Tile — Tug — live chance › Tug — live chance — chance 0.319, drift 0.03, grain 0.07, showDot 1, tint 1, vertical 0
- `library.shimmerLoading` — shimmer 508×340 r10 — Row 2 › Tile — Shimmer — loading › Shimmer — loading — ghost 1, ghostAlpha 0.15, grain 0.06, offset 1.5, period 2.4, sweep 0.7
- `library.markLogoInMotion` — mark 508×340 r10 — Row 2 › Tile — Mark — logo in motion › Mark — logo in motion — contours 1, grain 0.07, offset 0, size 0.28
- `library.letterHorizonBand` — horizon 508×340 r10 — Row 2 › Tile — Letter — horizon band › Letter — horizon band — band 0.34, dotX 0.64, grain 0.07, stipple 1, t0 0, tint 1, wave 0.012

**12 Won** (`X1pZRS`)

- `won.touchHero` — touch 1440×360 — Touch Hero — floor 0.24, freeze -1, grain 0.07, offset 6.9, ripple 1, target 0.72, touchX 0.62
- `won.receiptImage` — touch 600×300 r14 — After Row › Receipt Card › Receipt Image — floor 0.25, freeze 2.4, grain 0.07, offset 3, ripple 1, target 0.7, touchX 0.55

**13 Loading** (`WocEf`)

- `loading.skeleton` — shimmer 148×38 r6 — Asset Text › Asset Price Row › Price Skeleton — ghost 0, ghostAlpha 0.15, grain 0.06, offset 0.1, period 2.4, sweep 0.7
- `loading.priceChartShimmer` — shimmer 952×640 r14 — Market Body › Market Column › Price Chart — Shimmer — ghost 1, ghostAlpha 0.24, grain 0.06, offset 1.75, period 2.4, sweep 0.6
- `loading.markSpinner` — mark 36×36 r18 — Loader › Loader Chip › Mark Spinner — contours 0, grain 0.05, offset 0, size 0.42
- `loading.offlinePulseImage` — mark 120×120 r12 — State Offline › Offline Panel › Offline Pulse Image — contours 1, grain 0.07, offset 5, size 0.26

**14 Empty** (`yhjCG`)

- `emptyBets.chanceBarTug` — tug 392×12 r6 — Suggestion Cards › Suggestion SOL › Chance Bar — Tug — chance 0.319, drift 0.02, grain 0.05, showDot 0, tint 2, vertical 1
- `emptyBets.chanceBarTug2` — tug 392×12 r6 — Suggestion Cards › Suggestion BTC › Chance Bar — Tug — chance 0.41, drift 0.02, grain 0.05, showDot 0, tint 2, vertical 1
- `emptyBets.chanceBarTug3` — tug 392×12 r6 — Suggestion Cards › Suggestion ETH › Chance Bar — Tug — chance 0.36, drift 0.02, grain 0.05, showDot 0, tint 2, vertical 1

**M0 Splash** (`JpCgW`)

- `mSplash.screen` — mark 390×844 — whole screen — contours 1, grain 0.07, offset 0, size 0.22
- `mSplash.shimmerLoadingLine` — shimmer 180×4 r3 — Splash Loader › Shimmer — loading line — ghost 0, grain 0.05, offset 0.6, period 2.4, sweep 0.9

**M9 Won** (`y1f2M`)

- `mWon.touchSettlement` — touch 350×196 r14 — Placed Content › Placed Hero › Touch — settlement — floor 0.24, freeze -1, grain 0.07, offset 6.9, ripple 1, target 0.72, touchX 0.62

**16b OG won** (`OJD4w`)

- `ogWon.screen` — touch 1200×630 — whole screen — floor 0.14, freeze 6.3, grain 0.07, offset 6.9, ripple 1.1, target 0.55, touchX 0.8

**17 Why — Modal** (`hoyVE`, dark `AUr8v`) and **M11 Why — Sheet** (`zvcv5`)

- `why.pathsHero` — field 572×420 r12 — Why Modal › Why Body › Simulation Column › Paths Hero (UmH3f) — floor 0.1048, grain 0.06, now 0.7, showLine 0, start 0, target 0.8952 (lines 44 px in: u_target = 1 − 44/H, u_floor = 44/H)
- `why.sheetPathsHero` — field 350×262 r12 — Why Sheet › Paths Hero (Bs43P) — floor 0.1374, target 0.8626 (36 px in), dark borrowed from `why.pathsHero`
- `ui.whyThumb` — paths 52×36 r8 — Why Chance Button (r5nXy) › Why Thumb (J87Ee) — chance live, cycle 14, floor 0.16, grain 0.05, nowX 0.1, paths 18, t0 5, target 0.78, vol 0.18

## 9. "Why X%?" explainer (17 Why / M11 Why) — component spec

**Entry point:** `<WhyChanceButton chance={q.chance} onClick={open} />` (`src/components/ui/WhyChanceButton.tsx`, design r5nXy):
44 px, card fill, r12, line-2 hairline, padding 4/14/4/4, gap 10; 52 × 36 path-fan thumbnail (`ui.whyThumb`, live `u_chance`) +
"Why 31.9%? →" Inter 13/500 ink; hover = ink border; focus ring as Lpwks. It is on the Bet Card (home hero card, 02/03d cards), the
05 ticket (replaces the "Why chance" thumbnail block — keep it an explicit bordered button), the 04 featured market, 09 ("Why 53.7%
now?", `label` prop), and the M4 "Why 31.9%?" strip. Every place that shows a chance should open the explainer.

**Build it as** `src/components/why/WhyExplainer.tsx` (dialog shell: modal ≥ md, bottom sheet < md) + `WhyPaths.tsx` (canvas
simulation) + `why-sim.ts` (pure, unit-tested). Inputs: `{ symbol, price (live mark), target, floor, chance (engine quote),
ifRight, ifWrong, fees }` from the same `/api/quote` the opener shows — never invented numbers.

**Desktop modal (hoyVE, 1440 × 900):** overlay `c-ink-a3` light / `#000000A6` dark over the current screen. Box 960 wide (~754
tall), centred, r18, card fill, `shadow-modal` (0 30 80 #15151459), clip.
- Header (padding 18/24/18/28, bottom hairline): 44 px ink disc with Newsreader 22 initial · title "Why 31.9%?" Newsreader 28/1.15
  −0.5 px · sub "Chance SOL hits **$70** before **$58**" Inter 14 ink-2, prices 600 in up/down (`before-word-ui`). Right (gap 10):
  "● Live price **$61.83**" pill (line-2 hairline, padding 7/12, Inter 13 ink-2 + 13/600 ink, sage dot 7) and a 36 px close
  circle (`bg-ink-a1`, lucide x 16 ink-2).
- Body (padding 24/28, gap 32): **left column 572**, gap 14 —
  - Paths hero 572 × 420, r12, hairline, `why.pathsHero` grain under a `<canvas>` of the paths (originX 30, pad top/bottom 44,
    right 14). Glass chips (r6, padding 4/8, gap 5, `bg-glass`): top-left "**$70** Target · $8.17 above", bottom-left "**$58** Floor ·
    $3.83 below", top-right "**319** touched $70 first", bottom-right "**681** touched $58 first" (price/count Inter 13/600 up/down,
    note Inter 12 ink-2). Ink "Now $61.83" chip (mono 11, on-ink-2 / on-ink, r5, padding 3/7) at the origin.
  - Caption row: "Each line is one possible future for SOL, starting at $61.83." Inter 13 ink-2 · right "simulated time →" mono 11 ink-2.
  - Live counter (gap 24, top 6): "Chance" Inter 13 ink-2 over "31.9%" Newsreader 48/1 −1 px · detail (gap 8): "**319** of 1,000
    paths touched **$70** first" Inter 16 (counts/prices 600 up) · split bar 8 px, gap 3, r4, sage width = share · legend "✓
    Simulated 31.9% · matches the formula" Inter 13 ink-2 (check 14 up) and right "681 touched $58 first" Inter 13/500 down.
  - **Right column 300**, gap 18: "Why it’s 31.9%" Newsreader 24/1.2 −0.3 px, then 3 steps (24 px circle badge with line-2 ring,
    Inter 12/600 number; title Inter 15/600/1.3 ink; body Inter 14/1.45 ink):
    1. "Measure both distances" — "SOL is $8.17 below $70 and $3.83 above $58." + distance bar (clay seg | ink now-dot 10 with card
       ring | sage seg, 4 px, gaps labelled Inter 12/600 down/up, prices mono 11 ink-2 / ink).
    2. "The closer price is hit first more often" — "$58 is about 2× closer than $70, so SOL touches it first about 2× as often: 681 vs 319."
    3. "Chance = floor distance ÷ range" — "Your chance is the share of the range that sits on the floor side." + formula box
       (`bg-ink-a1`, r8, padding 9/12, mono 13 ink) "3.83 ÷ (8.17 + 3.83) = 31.9%".
    - Assumptions note (top hairline, padding-top 14, info icon 16 ink-2, Inter 13/1.45 ink-2): "No direction assumed: up and down
      moves are equally likely (no drift), so only distance matters. Fees ($0.11) are charged once and shown in your ticket. They
      never change the chance."
- Footer (top hairline, padding 16/28/20/28): left "↺ Replay [R]" and "⇆ Try other prices" outline pills (line-2, padding 10/16,
  Inter 14/500, icons rotate-ccw / sliders-horizontal 16, `kbd` R mono 11). Right (gap 24): "If right **$31.33**" / "If wrong
  **−$10.00**" (label Inter 12 ink-2 over `t-figure` up/down) and the ink CTA "Back to bet · $10 →" (padding 13/22, Inter 15/500).
- For a "down" bet (target below), swap colours/words consistently: the target is always sage, the floor always clay.

**Mobile sheet (M11, 390 × 844):** dim `#15151494` over M4; sheet from y 44, card, r 26/26/0/0, padding 10/20/26/20, gap 14:
grabber 36 × 5 line-2 · header (36 px disc, "Why 31.9%?" Newsreader 26/1.15, "SOL hits $70 before $58 · now $61.83" Inter 13,
34 px close) · paths hero 350 × 262 (`why.sheetPathsHero`, originX 20, pad 36, chips Inter 12 "$70 target", "319 hit $70 first"…)
· counter ("31.9%" Newsreader 40, "319 of 1,000 paths hit $70 first" Inter 14/500, split bar 6 px, "✓ Matches the formula" 12) ·
3 compact steps (22 px badges, title Inter 14/600/1.4, body 13/1.4 ink-2; step 3 body is the mono formula) · note Inter 12/1.4
ink-2 · actions "Replay" · "Prices" · ink "Back to bet →" (46 px) · payout line "If right **$31.33** · If wrong **−$10.00**" 12.

**Simulation (port `design/scripts/why-paths.js` exactly):** n = 1000 seeded (mulberry32) driftless Gaussian walks from the live price;
step = (target − floor) / 30 (`stepsPerRange` 30); discrete-overshoot correction 0.5826 × step (lines shifted outward) so the hit
share is unbiased; each path runs until it touches target or floor. Time axis x = (t/S)^0.75 up to 90 % of the width, then
compressed so the slowest paths still end in frame (S = 98.5th percentile of touch times). Sampling every 4 px. Seed 36 at
$61.83/$70/$58 gives exactly 319/1000 = 31.9%. Draw **all 1,000** on the canvas (design frames draw 320/240/220 for weight).
Colours per theme: up/down/ink = theme tokens, halo = card; dark path opacity 0.18, light 0.2–0.22.

**Motion (17 Why — Animation Spec m4cHEu / k5ikD):** open: overlay 0→1 200 ms ease-out; modal rise 16 px + scale 0.98→1 280 ms
cubic-bezier(0.2,0.8,0.2,1); sheet slides up 320 ms. Level lines draw L→R 0.10–0.45 s, chips fade 150 ms after. Origin dot pops
0.30 s (0.6→1, 240 ms), halo pulses once (24→40 px, 700 ms). Paths precomputed on open (~8 ms); head x = progress(t), progress =
easeInOutSine over 0.6–5.4 s; in-flight stroke ink 25 % 0.8 px; on touch the path turns sage/clay at 20 % in 240 ms, a 6 px tick
lands on that line, that count +1. Counter: whole numbers every frame (tabular); % = hits ÷ decided, labelled "so far" until the
last path lands, then "matches the formula" + check fade in (200 ms). Checkpoints (seed 36): 0.06 → 0/30/970 · 0.15 → 14/241/745
(5.5 %) · 0.3 → 112/463/425 (19.5 %) · 0.5 → 210/594/196 (26.1 %) · 0.7 → 278/652/70 (29.9 %) · 1 → 319/681/0. Settle at 5.4 s:
only the live dot moves; 2 target + 2 floor paths stay highlighted (85 %, 1.4 px, touch dots). Replay (R): paths fade 150 ms, new
seed, restart at 0.35 s; show "Simulated x% · formula 31.9%" (±1.5 pts is normal). Try other prices: target/floor steppers +
presets (Coin flip ±3% · Tight · Wide · Custom), debounce 250 ms, re-quote, re-simulate. Live price moves while open → header
updates + chip "Price moved to $61.95 · Replay"; never auto-restarts. Reduced motion: render the settled frame at once (no pulse,
no counting, fade-only 120 ms).

**A11y:** `role="dialog"` + `aria-modal`, labelled by the title; focus trap; Esc closes and returns focus to the opener; canvas
`aria-hidden`, with a text summary "319 of 1,000 simulated paths touched $70 first (31.9%)" in an `aria-live="polite"` region
that updates only when the run settles.
