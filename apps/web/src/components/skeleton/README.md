# components/skeleton — loading, slow and offline states (design.pen 13 `WocEf` / dark `q82JHK`)

Every grey block is the mockup's shimmer grain (`loading.skeleton`), so skeletons look like the mockup and share the one
WebGL pool (still frame under reduced motion). Skeletons keep the real layout so nothing jumps when data arrives.

| Export | Mockup node | Use |
|---|---|---|
| `Skel { w, h, r }` | "Skeleton" blocks | any placeholder bar / circle (`r={999}` pill, `r={h/2}` circle) |
| `Shimmer { className }` | "Skeleton" blocks | drop-in for a flat `animate-pulse bg-ink-a1` block: size and radius from classes (used by /markets, MobileMarkets, /bets, bet detail) |
| `MarketCardSkeleton` | luT5L | /markets grid, home markets |
| `OpenBetRowsSkeleton { rows }` | UOBRI | My bets rows, open-bets strip |
| `ChancePayoutSkeleton` | CdRJX | bet ticket chance block |
| `LoaderChip { label, steps }` | PBAkE | "Fetching Phoenix order book…" over a chart |
| `SlowPanel { title, sub, progress, body, onRetry }` | x2DPv | Phoenix slow / retrying |
| `OfflinePanel { body, spark }` | g2jwa1 | navigator offline, stale data |
| `MarketPageSkeleton { symbol, wait }` | FYobz + EVvRi | `/m/[symbol]` while `/api/markets` is pending (MarketScreen): breadcrumb, ink avatar, timeframe tabs, shimmer chart with the "Fetching Phoenix order book…" chip + Wallet · Market · Order book steps, stats-row skeleton, and a real ticket shell holding the URL's prices (`?u=&l=&d=&s=`) with a disabled "Waiting for live odds". `wait` (from `useRetry`) swaps the chip for the slow panel; offline swaps it for the Offline panel |
| `SlowRetryPanel { wait, lastMark, body }` | x2DPv | the slow panel wired to a real retry: "retrying in 3s · Attempt 2 of 5", clay countdown bar, Retry now |
| `StaleSpark { values }`, `utcTime()` | g2jwa1 | greyed sparkline + "17:00:04 UTC" for the offline / slow copy |
| `AppPageSkeleton { eyebrow, title }`, `HeaderSkeleton`, `TableSkeleton` | 08–11 | app pages loading |
| `LeaderboardSkeleton` | 10 (VHh9f) | `/leaderboard` loading: header, period pill, three podium cards (380 / 440 / 340) with the chart shimmer where their art goes, table, side cards |
| `ProfileSkeleton` | 11 (vqvKC) | `/profile` loading, the real layout: title + profile-mark pill, wallet card (its grain), P&L card with the chart shimmer, Win rate by asset / Bets by asset / Your stats (262 px), Activity + side card |
| `Busy`, `StateCaption` | — | `role=status` wrapper, specimen caption |

`use-connection.ts`: `useOnline()` (online/offline events), `useRetry(resource, key, retries)` (quiet back-off retries → `{ failed, waiting }`), `useCountdown(ms, key)`. `RetryWait.key` changes whenever the retry timer restarts (new attempt or a fresh failed response), so the slow panel's countdown and clay bar stay in step with the real retry. The market page shows the Offline panel above the chart (and blocks Bet) while the browser is offline.

`loading.tsx` files using them: `/leaderboard`, `/profile`, `/proof`. `/b/[code]` has no `loading.tsx` on purpose: a streamed
fallback fixes the status at 200, and an unknown share code must answer 404.
