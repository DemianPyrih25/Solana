# @before/core

Pure TypeScript bet math for Before (PLAN §4). Zero runtime dependencies.

- `reference/bet.py`: PLAN Appendix A, verbatim. Source of truth.
- `reference/golden.py`: writes `test/golden.json` (examples A/B/C, the A cash-out table, presets, the symmetric table, 200 seeded random cases). Run `pnpm --filter @before/core golden`.
- `src/quote.ts`: `quote(input)` returns the full §4 output, or `{ kind: "rejected", issues }` for invalid or crossed levels. It snaps levels to the tick by default.
- Building blocks: `probability` / `liveChance` (§4.2), `hittingTimes` / `survival` / `hittingQuantile` (§4.2), `size` / `sizeLong` / `sizeShort` / `liqPrice` / `bankruptcy` (§4.4), `outcomes` (§4.5), `orderLevels` / `slExecutionTicks` / `tpExecutionTicks` (§4.6), `cashOut` / `holdValue` (§4.7), `snapPrice` / `toTicks` / `usdcToNative` (§4.3.1), `evaluateGuards` (§4.3).
- Market parameters and live state are passed in by the caller. `REFERENCE_MARKETS` holds the 2026-12-06 values for tests and offline simulation only.

Where the code goes beyond Appendix A:
- Tick floor and ceil allow 1e-9 of slack, so 58·0.95/0.01 floors to 5510 and not 5509.
- `NO_PAYOFF` blocks a bet when fees plus expected funding exceed the upside (W ≤ 0). Canary mode cannot bypass it.
- `LOPSIDED` blocks a bet when the expected spot-funding credit outweighs the stop loss (Lo ≤ 0), which would show "get back if wrong" above the stake and a π outside (0, 1). This needs a far stop on the funding-receiving side and low σ (E[τ | stop first] of hundreds of days).
- Canary mode (D13) bypasses three guards: the cost block, the 50% max distance and the $5 product minimum. It never bypasses the 0.5% minimum, the lot rule, the 30-day limit, leverage, `NO_PAYOFF`, `LOPSIDED` or the liquidation check.
- The liquidation check (`sizing.ok`) also runs at the tick-rounded entry limit (`sizing.entryLimit`, §4.6 `maxPriceInTicks`), which can be one tick worse than P_in. That is the worst fill Phoenix actually accepts. At today's prices the close-fee term in D gives more than a tick of slack, so this only matters where tick/price is large (e.g. SOL under ~$12). For such inputs `ok` can be false where `bet.py` says true.
- The "at least" amount (`getBackIfTargetMin`) prices the TP at the execution limit actually sent, floor(U·0.995/tick)·tick (long) or ceil(L·1.005/tick)·tick (short), when `outcomes` gets `tick` (`quote` always passes it). `golden.py` computes `R_win_min` the same way.
- `lotRuleMinStake` uses 20·lot·P_in·D while the liquidation constraint binds. When the initial-margin cap binds (very close levels), it uses the larger per-$ cost (1 + f·Lmax)/Lmax, so the minimum shown really gives 20 lots.
- `holdValue` charges remaining funding on the entry notional q·P_fill. This matches the §4.8 table.
