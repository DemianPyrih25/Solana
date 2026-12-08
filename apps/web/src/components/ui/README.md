# components/ui — design-system primitives (v3 Grain)

All values come from design.pen (see `apps/web/DESIGN-PORT.md`). Prefer these + the CSS classes in
`app/globals.css` over ad-hoc Tailwind values.

| Component | File | Props | Mockup node |
|---|---|---|---|
| `Grain` | Grain.tsx | `fill` (registry key, lib/grain-fills.ts) **or** `shader` + `light`/`dark`; `uniforms` (live overrides, both themes), `darkUniforms`, `layer` (absolute background of a `relative isolate` parent), `radius` (default: node radius), `paused`, `stillTime`, `fps`, `className`, `style`, `children` | every shader fill |
| `chanceOverlay(chance, angle?, strength?)` | Grain.tsx | returns a CSS `linear-gradient` (sage 0→chance, clay chance→1) for tug bars / settle thumbs | "Live Chance Bar", "Settle Thumb" gradient overlays |
| `Art` | Art.tsx | `name` (lib/art.ts), `alt`, `small` (half-size file), `className`, `priority` | image fills (generated-*.png) |
| `Logo`, `LogoMark` | Logo.tsx | `href` (null = not a link), `tone` `"brand"` (marketing/footer/onboarding) \| `"app"` (app top bars), `className` | gfvn3 / z4b9R1 |
| `Button`, `buttonClass()` | Button.tsx | `variant` primary\|secondary\|glass\|paper\|ghost, `size` sm\|md\|lg\|xl, `block`, `href`, `external`, button attrs | kSiwr / gVx9M + variants |
| `BetCard`, `BetCardHead`, `BetCardBody`, `BetQuestion`, `RangeTrack`, `StatRow`, `Stat`, `CardNote`, `AssetMark`, `LiveLabel` | BetCard.tsx | see JSDoc; `Stat tone` ink\|up\|down, `figure` sans (Inter 20 amounts) \| serif (Newsreader 26 chance); `RangeTrack floor/target/now` + 3 labels | kh56F Bet Card |
| `WhyChanceButton` | WhyChanceButton.tsx | `chance` (0–1, live), `label?` ("Why 53.7% now?"), `onClick`, button attrs | r5nXy Why Chance Button (+ Lpwks focus ring) — opens the "Why X%?" explainer (DESIGN-PORT §9) |
| `LiveChip`, `LevelHandle`, `StatusChip` | Chips.tsx | `LevelHandle level="target"\|"floor"` + span attrs (drag handlers) | Live Chip lbO2H, Target/Floor Handle, footer Status Chip |
| `Stepper`, `ONBOARDING_STEPS` | Stepper.tsx | `current` (0-based; `steps.length` = all done), `steps`, `className` | x92xp6 Onboarding Stepper |
| `SectionHeader`, `Italic` | SectionHeader.tsx | `eyebrow`, `title`, `intro` (420 px right column), `aside`, `size` h1\|h2\|display-3, `tone` ink\|night, `id` | How/Markets/Liquidity/Share headers |
| `PageBand` | PageBand.tsx | `eyebrow`, `title`, `intro`, `children`, `fill` (default `home.closingField`) | (no mockup — FAQ/legal/404/proof title band in the Closing language) |
| icons | icons.tsx | `size`, svg props. Lucide paths: Search, Bell, Mountain, Ticket, Trophy, User, Twitter, Send, Github, MessageCircle, ArrowDownUp, ArrowLeft, History, GripVertical, Menu, Wallet, Sun, Check, ChevronDown, ArrowRight… | icon nodes (library "lucide") |
| older: `Question`, `ChanceBar`, `Sparkline`, `StatusPill`, `AssetBadge`, `MockBadge`, `LiveDot` | — | unchanged | — |

CSS classes (globals.css): type `t-display t-display-2 t-display-3 t-h1 t-h2 t-h3 t-h4 t-title-l t-title t-title-s t-title-xs
t-page t-num-xl t-num-l t-num-m t-num t-stat t-num-s before-word before-word-ui t-lead t-body t-body-sm t-small t-caption t-ui
t-stat-label t-label overline eyebrow t-kpi t-amount t-figure t-payout num t-mono t-mono-sm t-mono-xs t-mono-2xs t-kicker/label-mono`
(daily-use pass: see DESIGN-PORT.md §3); layout `page page-app section section-sm band-canvas band-paper
band-night`; surfaces `card glass float-card divider-y art-img`; controls `btn btn-{primary,secondary,glass,paper,ghost}
btn-{sm,lg,xl,compact} btn-block btn-icon chip segmented live-chip level-handle count-badge kbd field field-lg field-label field-hint`.
Shadows: Tailwind `shadow-{float,pill,handle,tooltip,crosshair,segment,tab,popover,modal,preview,sheet,share,tabbar,chip}`
(themed). Radii: `rounded-{xs,sm,md,field,btn,card,float}` = 4/6/8/10/12/14/16.
