# Before

Prediction markets powered by Phoenix perp liquidity. The full spec is [`../../docs/PLAN.md`](../../docs/PLAN.md).

`apps/web`: Next.js App Router + React + Tailwind v4. Design tokens live in `src/lib/theme.ts`
and are mirrored into `src/app/globals.css`. `public/shaders/` holds copies of `design/shaders/*.glsl`.

## Web UI

```
pnpm --filter @before/web dev          # copies shaders, then next dev
NEXT_PUBLIC_USE_MOCKS=1 pnpm --filter @before/web dev   # no backend needed
pnpm --filter @before/web typecheck | lint | test | build
```

- **Routes:** `/` landing, `/markets`, `/m/[symbol]` (chart + draggable levels + ticket), `/bets`
  (`?view=empty` previews the empty state), `/proof`.
- **Shaders:** `tools/copy-shaders.mjs` copies `design/shaders/*.glsl` into `public/shaders/`
  (runs before `dev` and `build`; `pnpm --filter @before/web shaders` on its own). Never edit the copies.
  `src/components/shader/ShaderCanvas.tsx` parses the pen.dev uniform annotations as-is, supplies
  `u_resolution`/`u_time`, caps DPR at 2, pauses offscreen and draws one still frame under
  `prefers-reduced-motion`. `ThemedShader` adds the light/dark palette.
- **API contract:** the server returns `src/lib/api-types.ts`; the UI reads the view shapes in
  `src/lib/api/types.ts`; `src/lib/api/adapt.ts` maps one to the other (tested against the real route
  handlers on recorded fixtures in `adapt.test.ts`). `src/lib/api/client.ts` is the only place that
  calls `/api/*`. By default (variable unset) the UI uses the live API only.
  `NEXT_PUBLIC_USE_MOCKS` = `1` (mocks only, offline) | `fallback` (API, then mocks for missing
  routes) | empty (API only). `next start` locally needs `GEO_ALLOW_UNKNOWN=1` (no geo headers). Mock data lives in `src/lib/api/mock/` and every screen
  shows a "Mock data" badge when it is used. `mock/model.ts` is a port of PLAN Appendix A for
  realistic numbers only; the real math is the server's.
- **Wallet:** `src/lib/wallet/` defines the `WalletConnector` seam (wallet-standard via `@solana/kit`
  lands in Phase 2). No connectors are registered yet, so nothing can sign.
- **Design reference:** `design-ref/*.png` are read-only exports of the v3 frames from `design.pen`.
