# lib/session — session, gate and demo mode (user fixes #2, #4, #5, #6)

One session for the whole app: **none**, a connected **wallet**, or **demo** mode. Never both.
`<SessionProvider>` is mounted in `components/chrome/AppProviders.tsx` (inside Geo + Wallet providers), with the
gate modal host `<BetGateHost/>`. `<DemoBanner/>` is in the root layout under `<SimulationBanner/>` (which now hides
itself in demo mode). Nothing else is wired yet: pages are the next phase.

## Files

| File | What |
|---|---|
| `SessionProvider.tsx` | `useSession()`, the gate request plumbing, exclusivity rules, `?demo=1`, runs the demo settler |
| `use-bet-action.ts` | `useBetAction()`: routes "Bet" to gate / real flow / demo flow |
| `mode.ts` | `SessionKind`, `?demo` helpers (`demoParamOn`, `stripDemoParam`), persisted demo flag (`before.session`) |
| `../demo/model.ts` | pure demo engine: place, first-touch settlement (live + candles), cash-out, views, totals |
| `../demo/store.ts` | localStorage store `before.demo.v1` (+ last live marks in memory) |
| `../demo/flow.ts` | `DemoBetFlowController` (same states as the real `BetFlowController`), `BetFlowDriver`, `demoBuilt`, `isDemoBuilt` |
| `../demo/use-demo.ts` | `useDemoState`, `useDemoBets`, `useDemoBet`, `useDemoCashOut`, `useDemoSettler` |
| `../demo/use-demo-flow.ts` | `useDemoBetFlow(enabled)` |
| `components/session/*` | `<DemoBanner/>`, `<BetGateModal/>` + `<BetGateHost/>`, `<ConnectOrDemo/>` |

## Real bets switch (user fix #10)

`real-bets.ts`: `REAL_BETS` is `NEXT_PUBLIC_REAL_BETS=1` (also `true|yes|on`); **default off** until after the
hackathon. Off: `useBetAction()` never runs the real controller (even with a connected wallet, "Bet" opens the gate);
the gate's "Connect wallet" connects nothing and shows `REAL_BETS_SOON` ("Real bets go live after the hackathon. Try
the demo meanwhile.") with "Try demo" (starts demo; from "Bet" the same bet continues in the demo); a plain
`connectWallet()` (header, banners, empty states) opens straight on that message; `ConnectButton` opens the gate
instead of the wallet picker; real cash-out refuses with the same message. The real code paths are unchanged behind
the flag (restart `next dev` / rebuild after flipping it: NEXT_PUBLIC_* is inlined).

## useSession()

```ts
const s = useSession();
s.kind            // "none" | "wallet" | "demo"
s.ready           // false during SSR/hydration and the wallet's silent reconnect → render skeletons, not empty states
s.address         // wallet address (kind "wallet"), else null
s.balance         // wallet: Before balance (GET /api/me/balance, 30 s); demo: demo balance; none: null
s.balanceLoading
s.demo            // DemoState (balance, bets[], startedAt) while kind === "demo", else null
s.realAvailable   // !geo.simulation. False → gate and empty states offer the demo only
await s.connectWallet()   // opens the gate in "connect" mode; true once connected + attested
await s.startDemo()       // demo on ($100 on first use; resumes stored demo bets). Disconnects a wallet first
s.endDemo()               // demo off; demo data stays on this device
s.resetDemo()             // demo back to $100, bets wiped
await s.openGate("bet" | "connect")  // low level: resolves "wallet" | "demo" | null
```

Exclusivity: `startDemo()` disconnects the wallet. A wallet the user connects (status went through "connecting")
ends demo mode. A wallet silently restored from an earlier visit while demo is on is disconnected (demo was chosen).
`?demo=1` (also `true|yes|on`) on any URL calls `startDemo()` and strips the param with `history.replaceState`.

## useBetAction() — the "Bet" button

```tsx
const action = useBetAction();
<button disabled={!canBet || action.busy} onClick={() => void action.bet(toQuoteRequestBody({ symbol, direction, upper, lower, stake }))}>
  Bet {usdShort(stake)}
</button>
{action.driver ? <BetFlowSheet controller={action.driver} state={action.state} question={…} /> : null}
```

- `mode`: `"real"` (wallet, allowed region) · `"demo"` · `"none"` (no session, or wallet in a restricted region).
- `bet(req)`: real → `BetFlowController.start`; demo → `DemoBetFlowController.start`; none → opens the gate, then
  starts the chosen flow with the same request once its session is live (no second press).
- `driver`/`state`: what the sheet renders. Watch `state.step === "success"` exactly as today (MarketScreen →
  `PlacedBet`), for both modes.
- **Wiring needed**: `BetFlowSheet`'s `controller` prop must be typed `BetFlowDriver` (from `@/lib/session` or
  `@/lib/demo/flow`) instead of the `BetFlowController` class. Same for `PlaceBetButton`.
- Replace the ticket's `ConnectButton label="Bet $10"` / "Simulate" path (MarketScreen `BetAction`) with a plain button
  calling `action.bet(...)`. The old geo "Simulated: …" line is superseded by demo mode.

## Demo bets on the existing screens

A demo bet is a `MyBetView` (same shape as GET /api/me/bets), so cards, detail, cash-out panels render it unchanged.

- Ids and signatures start with `demo-`: `isDemoId(id)` / `isDemoSignature(sig)` (`@/lib/demo/model`). **Never** build
  a Solscan URL from them (BetPlaced currently falls back to `solscan.io/tx/${sig}` — guard it), never call
  `/api/bets/:id/*`, `/b/{code}` share or OG routes for them.
- `isDemoBuilt(built)` (`@/lib/demo/flow`): the review/placed screens should hide "What this transaction does",
  program chips, network/setup/withdraw lines, and show "Demo bet · no real money" instead. The review's
  `describe.network.feeSol` is 0 and `describe.tx.programs` is empty for demo.
- My bets: `kind === "demo"` → `useDemoBets()` → `{ bets: MyBetView[], balance, summary, pricing }` instead of
  `useMyBets()`. Live fields (mark, liveChance, progress, cashOutValue, holdValue) come from the settler's last marks.
- Bet detail `/bets/[id]`: `isDemoId(id)` → `useDemoBet(id)`; if undefined after `session.ready`, show not-found.
- Cash out: `const cashOut = useDemoCashOut(); const value = await cashOut(id)` (rejects with `DemoError`, e.g.
  `NOT_OPEN` when the bet settled first, `NO_PRICE`). Value = core `cashOut()` at the live mark ∓ exit slippage.
- Profile & wallet: `session.balance` + `useDemoBets().summary` (`DemoSummary`: balance, startBalance, inBets, open,
  settled, won, lost, cashedOut, pnl, best). Offer `resetDemo()` and `endDemo()`.
- Leaderboard: demo results are NOT on the server board. Show the demo player locally (e.g. a "You · demo" row from
  `summary`), clearly labelled, never merged into real ranks.
- /proof and the landing feed read only server data; demo bets never reach them.

## Settlement rules (demo)

- First touch on live marks (GET /api/markets, 5 s, only while demo has open bets; mock data never settles).
- Gap > 20 s since a bet's last check (page closed, tab hidden): candle catch-up first
  (`/api/markets/:s/candles`, 1m ≤ 4 h, 5m ≤ 24 h, 1h ≤ 7 d, 4h ≤ 30 d, else 1d). The first candle whose high/low
  reached a level settles it at that candle's time. One candle through both levels: the level nearer its open wins,
  flagged `ambiguous`. Coarse candles that contain the entry are skipped (they hold pre-entry prices).
- Amount: §4.5 math from the real quote — exit at the level with display slippage, fees both sides, funding for the
  time actually open; loss capped at the stake. Known simplification: the demo exits at the floor even when a real
  stop could gap past it (the ticket's worst case).

## Components (components/session)

- `<DemoBanner/>` — already mounted. "Demo mode · no real money · Connect wallet for real bets" + "Exit demo".
- `<BetGateModal/>` — opened via the session only (`<BetGateHost/>` is mounted). Connect path: 18+/region checkbox
  must be ticked → wallet rows (same as /start) → eligibility signature (GET/POST /api/attest, skipped if already
  attested). Restricted region (geo): the connect card explains and only "Try demo" works.
- `<ConnectOrDemo title body? className? children?/>` — empty state for My bets / Profile with no session:
  "Connect wallet" (→ `connectWallet()`) + "Try demo" (→ `startDemo()`).
