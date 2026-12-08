# "Why X%?" explainer (DESIGN-PORT §9)

17 Why — Modal (`hoyVE` / dark `AUr8v`) on ≥ md, M11 Why — Sheet (`zvcv5`) below; motion per 17 Why — Animation Spec (`m4cHEu` / `k5ikD`).

| File | What |
| --- | --- |
| `WhyChanceTrigger.tsx` | Drop-in opener: `WhyChanceButton` (r5nXy) or a custom trigger (`children={(open) => …}`) + the explainer. Stops click propagation, so it can sit inside a card link. |
| `WhyExplainer.tsx` | Controlled dialog (`open`, `onClose`). Native `<dialog>.showModal()` portalled to `<body>`: inert page = focus trap, Esc closes, focus returns to the opener. Uses the opener's `quote` when it is for the prices shown (no fetch of its own, so no doubled quote traffic); fetches `/api/quote` itself (5 s refresh) only for tried prices or openers without a quote. Phones: the M11 sheet has a pinned footer and drag-down-to-dismiss on the grabber/header. |
| `WhyPaths.tsx` | Canvas of the simulation (DPR-aware, 60 fps, aria-hidden). Settled paths are committed to an offscreen layer once; a frame only redraws paths in flight. |
| `why-sim.ts` | Pure port of `scripts/why-paths.js` (seeded mulberry32 driftless walks, step = range / 30, 0.5826 σ overshoot correction, time warp 0.75). Seed 36 at $61.83 / $70 / $58 → 319 / 1000; the spec checkpoints are unit-tested. |
| `why-copy.ts` | Pure copy: step 2's ratios (`ratioText`, `closerCopy`), the settled note (`matchText`, 2 standard errors) and the footer amounts (`footerAmounts`, the ticket's `outcomeCopy`). |

```tsx
<WhyChanceTrigger symbol="SOL" direction="up" upper={70} lower={58} stake={10} chance={q.chance} quote={q} />
<WhyChanceTrigger {...bet} chance={c} outcomes={bet} label={`Why ${pct(c)} now?`} ctaLabel="Back to my bet" />  // placed bet: its own payouts
<WhyExplainer open={open} onClose={…} {...bet} quote={q} onUsePrices={setLevels} />                          // controlled
```

Props worth knowing: `chance` (the number on the opener's button: the run starts at the price where b / (a + b) equals it,
so "Why 27.5%?" always opens "Why 27.5%?"; `WhyChanceTrigger` holds its button on that number while the explainer is open),
`mark` / `tick` (used when no chance is given), `onUsePrices(levels)` (CTA becomes "Use these prices · $10" after "Try other prices"), `ctaHref` / `ctaLabel`,
`outcomes` (a placed bet's own get-back amounts for If right / If wrong), `onExplained(chance | null)` (the chance the title
explains for the opener's prices; null while trying other prices). Openers hold their figures on it while open so the
screen shows one number: `WhyChanceTrigger` does this itself, the 05 market screen holds its ticket chance, formula and
"Why X%?" tile on it (a replay at the live price moves them together).

Honesty rules: the title, steps and formula use the engine chance from `/api/quote`. The big counter is the simulation
while it runs ("So far"); once the run lands it settles on the quoted chance ("Chance", as in the mockup) and the note
under it says what this run gave, on desktop and phone alike: "Simulated x% · matches the formula" when the run is
within two Monte Carlo standard errors of the formula (2·√(p(1 − p)/1000) ≈ ±2.9 pt at 29 %, `why-copy.ts`), else
"Simulated x% · formula y%". This note is never truncated: with long prices the "n touched … first" label wraps to its own line instead. The running "So far" figure is set in
ink-3 and shows "—" until 30 paths have landed, so an early 2.6 % never reads as the chance. M11 has no label over the figure.
Every open and every Replay uses a new random seed (`nextSeed`) and plain independent paths (no antithetic pairs), so each
run lands with the natural spread (≈ ±1.5 pt at 1,000 paths: e.g. 291, 305, 302 of 1,000); seeded runs stay deterministic
in tests (seed 36 → 319, the spec checkpoints). Step 2 gives the real ratios with one decimal: the distance ratio from the
distances (far / near, "2.4× closer") and, once the run has landed, the frequency ratio from its counts (closer / farther,
"about 2.3× as often: 697 vs 303"); mid-run it says "more often" without a number. Near-equal distances (< 1.1×) read
"about the same distance". The footer uses the bet ticket's outcome format and helper (`outcomeCopy`): "If right +$12.98 ·
If wrong −$5.97" with "get back $X" under each, so the numbers equal the ticket's for the same stake.
The header chip is the mockup's "● Live price $…" (solid sage dot with a soft halo, no fade); when the live price has ticked
away from the run's, the caption says where the run began; a move worth ≥ 0.5 pt (`MOVED_SHARE`) switches the chip to
"Explained at $… · live $…" and shows "Price moved to $… · chance now y% · Replay at this price" UNDER the
paths hero (never over its lines, dots or chips). The run never restarts by itself. Without any quote the header still
shows the opener's chance and both prices, and the error explains what is missing.

"Try other prices": presets, then Target / Floor steppers ($ prefix, market decimals). +/− and ↑/↓ move a price by a
1-2-5 amount near 0.5 % of the price (SOL ≈ $0.50); typed prices snap to the market step. Buttons are 44 px on phones
(36 px with a 44 px hit area on desktop); "Reset" returns to the bet's prices.

Dev preview: `/dev/why?symbol=SOL&d=up|down&u=70&l=58&s=10&open=1` (404 in production).
