# @before/phoenix

Typed client for the public Phoenix REST API (`https://perp-api.phoenix.trade`): reads, the instruction-BUILDER
routes, and the **unsigned** transaction composer for bets, cash-outs and API onboarding (PLAN §4.6, §7.3, §7.8).
Nothing here signs, holds keys, moves funds or submits transactions: the user's wallet signs (D9, D10).

| File | What |
|---|---|
| `src/types.ts` | Wire types, handwritten from `openapi.json` and checked against recorded responses (`LIVE:` notes mark spec deviations) |
| `src/http.ts` | GET-only JSON transport: per-attempt timeout (8 s), 2 retries with exponential backoff + jitter, `Retry-After`, `PhoenixApiError` |
| `src/cache.ts` | `TtlCache`: in-memory TTL cache with in-flight de-duplication; failures are never cached |
| `src/client.ts` | `createPhoenixClient()`: markets, market, exchange status, mark price, stats (latest + history), orderbook, candles, funding rates/overview, positions (+ pagination), position, trader state |
| `src/units.ts` | tick/lot math, price ⇄ ticks, USD → native USDC, funding % per interval → φ per day, timestamp normalization |
| `src/market-params.ts` | `toMarketParams()`: tick, lot, Lmax, maintenance m, fees, caps per market |
| `src/orders.ts` | Types + body builders: bracket open (`greaterTrigger`/`lessTrigger`/`sizePercent: 100`), cancel conditional, reduce-only close |
| `src/ix-client.ts` | `createPhoenixIxClient()`: POST `/v1/ix/place-isolated-market-order-enhanced`, `place-isolated-market-order`, `cancel-conditional-order`, `place-position-conditional-order`, `/v1/exchange/build-register-ixs`, `send-register-ixs` (relay of a user-signed tx, never retried). Responses shape-checked |
| `src/rpc.ts` | Minimal JSON-RPC: blockhash, `simulateTransaction` (sigVerify false, replaceRecentBlockhash true), ALT reads, Helius `getPriorityFeeEstimate`. No submit method |
| `src/tx-config.ts` | Env config (below) and `TxConfigError` with the env var to set |
| `src/compose.ts` | @solana/kit v0 composition: CU limit + price, instructions, `Memo(before:v1:<betId>)`, ALT compression; `verifyTransaction` (allow-list from `@before/core`, fee payer, signers, ≤ 1,232 bytes); `lookupTableCandidates` |
| `src/describe.ts` | "This transaction: deposit $10.11 USDC, open isolated long …, attach TP $70 / SL $58" (drawer) + Before-vocabulary lines; `inspectWireTransaction` reads CU, priority fee, memo, programs and signers back from wire bytes |
| `src/chain-state.ts` | Trader state → cross balance (native USDC), free collateral, idle children, isolated positions + trigger refs; positions → settlement facts + §4.9 terminal hint |
| `src/rise-adapter.ts` | Lazy `@ellipsis-labs/rise@0.13.0`: deposit ixs, child→parent sweep, Flight fee-collector PDA, path B (`buildPlaceMarketOrderFlow` + `flight.wrapInstructionWithFlight`) |
| `src/bet-tx.ts` | `buildBetTransactions()`: paths A/B/C, deposit = shortfall rounded up to the cent, §4.4 check 2 on Phoenix's liquidation estimate, size fallback (drop sweep → split funding → refuse), simulate at 1.4M CU then tighten the limit, allow-list check, descriptions |
| `src/cashout-tx.ts` | `buildCashOutTransaction()`: book walk ± 0.5% limit, cancel each trigger + reduce-only all-or-none close (REST, or Rise with explicit subaccount), `:close` memo |
| `src/onboarding.ts` | `buildRegisterTransaction()` / `submitRegisterTransaction()` (API onboarding, F2 step 3) |
| `src/tx-deps.ts` | `createTxDeps()`: wires the above from env |

Cache defaults (PLAN §7.4): markets 60 s, candles 5 s, funding 60 s, exchange status 10 s; mark price,
stats, orderbook, positions and trader state are never cached. Override with `createPhoenixClient({ cache: {...} })`
or disable with `cache: false`.

```ts
import { createPhoenixClient, toMarketParams } from "@before/phoenix";
const phx = createPhoenixClient();
const sol = toMarketParams(await phx.getMarket("SOL"));   // tickUsd 0.01, lotSize 0.01, maxLeverage 25, m 0.02
const p0 = await phx.getMarkPrice("SOL");
const candles = await phx.getCandles("SOL", { timeframe: "1h", limit: 720 }); // σ input, use markClose
```

## Transaction composer (server side)

```ts
import { createTxDeps, readTraderFunding, buildBetTransactions, createPhoenixClient } from "@before/phoenix";
import { quote } from "@before/core";
const deps = createTxDeps();                                   // env → config, REST, RPC, Rise
const funding = await readTraderFunding(createPhoenixClient(), wallet);
const built = await buildBetTransactions({ betId, authority: wallet, quote: q, tick, maintenance, funding }, deps);
// built.transactions[]: { role: "fund" | "bet", base64 (unsigned), bytes, programs, computeUnitLimit,
//   computeUnitPriceMicroLamports, maxNetworkFeeLamports, simulation, description }. Sign in this order.
```

Errors: `TxConfigError` (missing/invalid env; `envVar` says which), `BetBuildError` with `code`
`LEVELS_CROSSED | NO_LOTS | REST_REFUSED | PATH_B_BRACKET_REFUSED | LIQ_ESTIMATE_OUTSIDE_BOUND | TX_TOO_LARGE | TX_REJECTED`.
On `LIQ_ESTIMATE_OUTSIDE_BOUND` re-quote with N × 0.97 (core `sizeWithRetry`) and rebuild (§4.4 check 3).

| Env | Default | Meaning |
|---|---|---|
| `FLIGHT_BUILDER_AUTHORITY` | — (**required to build**) | Our Flight builder public key (operator registers it, §8.1) |
| `BEFORE_OPEN_PATH` | `A` | D4 path, from Phase 0 T1 |
| `BEFORE_ALT_ADDRESS` | — | Our ALT. **Without it a zero-balance bet does not fit in one tx** (see findings) and is split (path C) |
| `SOLANA_RPC_URL` › `HELIUS_RPC_URL` › `ORBITFLARE_RPC_URL` | public mainnet RPC | Blockhash, simulation, ALT reads; Helius also gives priority fees |
| `BEFORE_CU_LIMIT` | 350000 | Used only when simulation fails; otherwise the limit is measured CU × 1.15 + 20k |
| `BEFORE_CU_PRICE_MICROLAMPORTS` | 50000 | Priority fee when no Helius estimate; capped at 2,000,000 |

## Tests

```sh
pnpm --filter @before/phoenix test                 # unit tests on recorded fixtures (no network)
PHOENIX_LIVE=1 pnpm --filter @before/phoenix exec vitest run src/live.test.ts   # opt-in live smoke test (~8 GETs)
PHOENIX_LIVE=1 pnpm --filter @before/phoenix exec vitest run src/live-tx.test.ts  # build + simulate a bet (unsigned) for a public trader
#   PHOENIX_LIVE_TRADER=<pubkey> PHOENIX_LIVE_SYMBOL=BTC|ETH|SOL; PHOENIX_RECORD=1 rewrites test/fixtures/live-*.json
pnpm --filter @before/phoenix record-fixtures      # re-record test/fixtures (~20 read-only GETs)
```

`live-*.json` and `trader-state-active.json` were recorded on 2026-12-07 for a public, already-onboarded mainnet trader
(public key only, found via `/v1/trades/{symbol}/fills` → fill tx → fee payer). Other fixtures in `test/fixtures` were recorded on 2026-12-06 and trimmed (markets and funding overview to SOL/ETH/BTC,
orderbook to 5 levels). `positions-synthetic.json` is hand-written (no public trader with positions was available);
`positions-empty.json` and `trader-state-cold.json` use the System Program address as the pubkey.

## Findings (2026-12-06, live API + Rise 0.13.0)

**T9, Rise runtime:** `@ellipsis-labs/rise@0.13.0` is on npm, installed exactly pinned. It declares
`engines: { bun: ">=1.4.4" }` but **imports fine in Node 24.14.1** (dynamic `import()`, about 1.3 s cold, 1023 exports).
`createPhoenixClient`, `buildPlaceMarketOrderFlow`, `priceUsdToTicksWithMarketParams`, `MarginType` and
`flight.wrapInstructionWithFlight` are present. Note that `wrapInstructionWithFlight` is under the `flight`
namespace, not a top-level export. Rise's tick conversions agree with ours for SOL, ETH and BTC (`src/rise.test.ts`).

**T9, candles:** `GET /v1/candles/{symbol}?timeframe=…&limit=…`. Accepted timeframes: `1s 5s 1m 5m 15m 30m 1h 4h 1d`.
`1s` and `5s` return `[]` for SOL. `15s 3m 2h 6h 8h 12h 3d 1w 1M 1H 60` return 400 `{"error":"Invalid timeframe: …"}`.
`timeframe=1h&limit=720` returns 720 candles, oldest first; the last one is the current partial hour. Every candle has
`time` (ms), `open/high/low/close` and `markOpen/markHigh/markLow/markClose`, plus `volume`, `volumeQuote` and `tradeCount`.

**T9, CORS:** REST responds with `access-control-allow-origin: *` (GET and the OPTIONS preflight), and
`access-control-expose-headers: x-phoenix-ctr-hash,retry-after`. A WebSocket upgrade on `/v1/ws` with an `Origin` header
returns `101` with `access-control-allow-origin: *`. Browser reads are possible, but PLAN still routes them through our cached API.

**Spec vs live differences** (the types follow the live API):
- Symbols are bare: `SOL`. `SOL-PERP` returns 404, even though the spec examples and the Rise README use it.
- `takerFee`/`makerFee` are fractions (`0.00035` = 3.5 bps), although the spec says "percent".
- `funding/{symbol}/rates` → `rates[].timestamp` is Unix **seconds** (a number), not ISO. `fundingRatePercentage` is a
  string, % per hour (SOL ≈ 0.0013).
- `funding/overview` → `fundingRate` is in **bps** per interval (SOL 0.132), not "a decimal". Timestamps are seconds.
- `trader/state` → margin amounts are `{value, decimals, ui}` objects (as in Rise's `TokenAmount`), not strings.
  Empty `positions/orders/splines/triggers` arrays are omitted.
- `users/{pk}/positions` without `traderPdaIndex` returns a 400 plain-text error, so the client always sends it (default 0).
- Error bodies are `{"error": "..."}` JSON (404), or plain text for some 400s.
- `GET /v1/view/exchange/status` → `"gated": true` at the time of recording.

**Order semantics from Rise 0.13.0** (README + `.d.ts`): request `side` is `"buy"|"sell"`. For a short entry the closing
triggers are `side: "buy"`, with TP as `lessTrigger` and SL as `greaterTrigger`. `transferAmount` is native USDC: the README
example uses `10_000_000` for $10, which supports PLAN Q6's 1e6 assumption. `CancelConditionalOrderRequest.executionDirection`
is `"greater_than"|"less_than"`. Still UNVERIFIED (Phase 0): `orderKind: "ioc"` on triggers (T2), `maxPriceInTicks`
semantics for sells (Q6), and which subaccount a reduce-only close targets (T6).

## Findings (2026-12-07, live builder + simulation, unsigned, public trader `BdHB…8BBA`)

Partial evidence for **T1** (no wallet of ours, no Flight builder yet, so the request had no `flightBuilderAuthority`):

- `place-isolated-market-order-enhanced` **accepted** a BTC ±5% $10 bracket (`greaterTrigger`/`lessTrigger` with
  `orderKind:"ioc"`, `sizePercent:100`, `side:"buy"`/`"sell"` spelling) and returned 8 Phoenix instructions plus
  `estimatedLiquidationPriceUsd`. Composed with CU limit + price + Memo: **906 bytes, no ALT**. **Simulation succeeded**:
  **≈ 825–831k CU** (this trader has 61 subaccounts and ~108 positions; a fresh wallet should need far less, but the
  350k default from the draft is not safe → the composer measures and tightens; re-measure for a fresh wallet in T1).
- Inline deposit (Rise: ATA create, Ember wrap, Phoenix `DepositFunds`) + open + bracket: **1,292 bytes without an ALT
  (over 1,232)**, 737 bytes with a hypothetical ALT holding every non-signer account (lower bound: user-specific
  accounts cannot be in our shared ALT). ⇒ path A from zero balance **needs `BEFORE_ALT_ADDRESS`**; without it the
  composer splits into a funding tx + bet tx (path C).
- Whether the builder accepts a **zero Phoenix balance** is still UNVERIFIED: this trader had ~$56 free cross collateral.
- **Refusal seen:** `400 "Cannot place isolated order: Cross margin position already exists for SOL. Close your cross margin
  position first or set allow_cross_and_isolated_for_asset to true."` (answers part of Q6; consistent with D6).
- §4.4 check 2: Phoenix's estimate ($43,604.35) sat **0.23 % above** our long model at the expected fill ($43,503) and
  below ours at the worst fill ($43,644); shifted to the worst fill it cleared L* by ≈ $100. Keep check 2.
- Trader-state units: `subaccounts[].collateral` is **native USDC** (`"77512783"` = $77.51), not dollars.
