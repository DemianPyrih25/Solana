/**
 * Request TYPES and pure request-BODY builders for the Phoenix instruction builders
 * Before will use (PLAN §3 D5, §4.6, §7.3). Nothing here performs I/O.
 *
 * The code that POSTs these bodies lives in ./ix-client.ts and the transaction composer in
 * ./bet-tx.ts, ./cashout-tx.ts and ./onboarding.ts. Field semantics still marked UNVERIFIED are
 * confirmed by the Phase 0 spike (PLAN §8.1 T1/T2/T6).
 *
 * Field names follow OpenAPI `PlaceIsolatedMarketOrderRequest`,
 * `ConditionalTriggerRequest` and `CancelConditionalOrderRequest`.
 */

/** Builder route paths (called by ./ix-client.ts). */
export const PHOENIX_IX_ROUTES = {
  placeIsolatedMarketOrder: "/v1/ix/place-isolated-market-order",
  placeIsolatedMarketOrderEnhanced: "/v1/ix/place-isolated-market-order-enhanced",
  cancelConditionalOrder: "/v1/ix/cancel-conditional-order",
  placePositionConditionalOrder: "/v1/ix/place-position-conditional-order",
} as const;

/** Order side on REST builder requests (Rise README example uses "buy"/"sell"). */
export type OrderSide = "buy" | "sell";
/** `StopLossOrderKind` enum. Using "ioc" on `ConditionalTriggerRequest` is UNVERIFIED (T2). */
export type TriggerOrderKind = "ioc" | "limit";
/** Values from Rise 0.13.0 `CancelConditionalOrderExecutionDirection`; OpenAPI types it as a free string. */
export type ConditionalExecutionDirection = "greater_than" | "less_than";
/** Matches the DB enum in PLAN §7.5: up_first = long, down_first = short. */
export type BetDirection = "up_first" | "down_first";

export interface ConditionalTriggerRequest {
  side: OrderSide;
  orderKind?: TriggerOrderKind | null;
  triggerPriceInTicks?: number | null;
  executionPriceInTicks?: number | null;
  /** USD alternatives to the tick fields. Before always sends ticks. */
  triggerPrice?: number | null;
  executionPrice?: number | null;
}

export interface TpSlOrderConfig {
  numBaseLots?: number | null;
  orderKind?: string | null;
  quantity?: number | null;
  takeProfitTriggerPriceInTicks?: number | null;
  takeProfitExecutionPriceInTicks?: number | null;
  stopLossTriggerPriceInTicks?: number | null;
  stopLossExecutionPriceInTicks?: number | null;
  takeProfitTriggerPrice?: number | null;
  takeProfitExecutionPrice?: number | null;
  stopLossTriggerPrice?: number | null;
  stopLossExecutionPrice?: number | null;
}

/** OpenAPI `PlaceIsolatedMarketOrderRequest` (also used by the `-enhanced` route). */
export interface PlaceIsolatedMarketOrderRequest {
  authority: string;
  symbol: string;
  side: OrderSide;
  /** Native USDC (1e6 per $1; Rise README example: 10_000_000 for $10). Required by the spec. */
  transferAmount: number;
  numBaseLots?: number | null;
  minBaseLotsToFill?: number | null;
  minQuoteLotsToFill?: number | null;
  quantity?: number | null;
  /** Worst price for the fill. Semantics for sells UNVERIFIED (PLAN Q6). */
  maxPriceInTicks?: number | null;
  pdaIndex?: number | null;
  feePayer?: string | null;
  positionAuthority?: string | null;
  isReduceOnly?: boolean | null;
  skipTransferToParent?: boolean | null;
  /** Before never sets this (PLAN §4.6): it would sweep the D2 buffer back to cross. */
  targetLeverage?: number | null;
  allowCrossAndIsolatedForAsset?: boolean | null;
  flightBuilderAuthority?: string | null;
  flightFeeCollectorTrader?: string | null;
  /** Legacy; never combined with greater/lessTrigger. Before never uses it (D5). */
  tpSl?: TpSlOrderConfig | null;
  greaterTrigger?: ConditionalTriggerRequest | null;
  lessTrigger?: ConditionalTriggerRequest | null;
  /** Must be 100 with greater/lessTrigger. */
  sizePercent?: number | null;
  transferSpotCollateralAmounts?: Record<string, number>;
}

/** OpenAPI `CancelConditionalOrderRequest`. */
export interface CancelConditionalOrderRequest {
  authority: string;
  traderPdaIndex: number;
  symbol: string;
  conditionalOrderIndex: number;
  executionDirection: ConditionalExecutionDirection;
  isIsolated?: boolean;
  traderSubaccountIndex?: number | null;
  positionAuthority?: string | null;
}

/** A bracket body: both legs, full size, IOC, no tpSl, no targetLeverage. */
export type BracketOpenRequest = PlaceIsolatedMarketOrderRequest & {
  sizePercent: 100;
  greaterTrigger: ConditionalTriggerRequest;
  lessTrigger: ConditionalTriggerRequest;
  minBaseLotsToFill: number;
  numBaseLots: number;
  maxPriceInTicks: number;
};

export type ReduceOnlyCloseRequest = PlaceIsolatedMarketOrderRequest & {
  isReduceOnly: true;
  transferAmount: 0;
};

/** One exit leg in integer ticks (computed by @before/core, PLAN §4.6). */
export interface LegTicks {
  triggerPriceInTicks: number;
  executionPriceInTicks: number;
}

export interface BracketOpenParams {
  authority: string;
  symbol: string;
  direction: BetDirection;
  numBaseLots: number;
  /** ceil(P_in/tick) for longs, floor(P_in/tick) for shorts. */
  maxPriceInTicks: number;
  /** Stake C in native USDC (C × 1e6). */
  transferAmount: number;
  /** Leg at U: target for up_first, stop for down_first. */
  upper: LegTicks;
  /** Leg at L: stop for up_first, target for down_first. */
  lower: LegTicks;
  flightBuilderAuthority: string;
  /** MVP: the user pays (D9). Defaults to `authority`. */
  feePayer?: string;
  /** Default 0. */
  pdaIndex?: number;
  /** Default "ioc" (both legs, PLAN §4.6). */
  orderKind?: TriggerOrderKind;
}

export class OrderRequestError extends Error {
  override readonly name = "OrderRequestError";
}

function assertInt(name: string, value: number, min = 1): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new OrderRequestError(`${name} must be a safe integer ≥ ${min}, got ${value}`);
  }
}

function assertPubkey(name: string, value: string): void {
  // Base58, 32–44 chars. Shape check only; the builder route validates for real.
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) throw new OrderRequestError(`${name} is not a base58 pubkey`);
}

/**
 * PLAN §4.6 bracket open: market order + target + stop in one request.
 *
 *   up_first (long):   side buy;  greater = TP sell @U (exec ≤ trigger); less = SL sell @L (exec ≤ trigger)
 *   down_first (short): side sell; greater = SL buy  @U (exec ≥ trigger); less = TP buy  @L (exec ≥ trigger)
 *
 * Also enforces §4.3/§4.10 at build time: the worst entry price must lie strictly
 * between the two trigger levels. Bankruptcy clamping of the SL execution price is
 * `@before/core`'s job; this only checks direction-consistency of each leg.
 */
export function buildBracketOpenRequest(p: BracketOpenParams): BracketOpenRequest {
  assertPubkey("authority", p.authority);
  assertPubkey("flightBuilderAuthority", p.flightBuilderAuthority);
  if (p.feePayer !== undefined) assertPubkey("feePayer", p.feePayer);
  if (!p.symbol) throw new OrderRequestError("symbol is required");
  assertInt("numBaseLots", p.numBaseLots);
  assertInt("maxPriceInTicks", p.maxPriceInTicks);
  assertInt("transferAmount", p.transferAmount);
  assertInt("pdaIndex", p.pdaIndex ?? 0, 0);
  for (const [name, leg] of [["upper", p.upper], ["lower", p.lower]] as const) {
    assertInt(`${name}.triggerPriceInTicks`, leg.triggerPriceInTicks);
    assertInt(`${name}.executionPriceInTicks`, leg.executionPriceInTicks);
  }
  const U = p.upper.triggerPriceInTicks;
  const L = p.lower.triggerPriceInTicks;
  if (!(L < p.maxPriceInTicks && p.maxPriceInTicks < U)) {
    throw new OrderRequestError(`maxPriceInTicks ${p.maxPriceInTicks} must lie strictly between ${L} and ${U}`);
  }

  const long = p.direction === "up_first";
  const exitSide: OrderSide = long ? "sell" : "buy";
  // Selling exits fill at or above the execution price, so it must be ≤ trigger; buying exits the opposite.
  const legOk = (leg: LegTicks) =>
    long ? leg.executionPriceInTicks <= leg.triggerPriceInTicks : leg.executionPriceInTicks >= leg.triggerPriceInTicks;
  if (!legOk(p.upper) || !legOk(p.lower)) {
    throw new OrderRequestError(
      `execution price must be ${long ? "≤" : "≥"} trigger on both legs for a ${long ? "long" : "short"} bracket`,
    );
  }

  const orderKind = p.orderKind ?? "ioc";
  const leg = (l: LegTicks): ConditionalTriggerRequest => ({
    side: exitSide,
    orderKind,
    triggerPriceInTicks: l.triggerPriceInTicks,
    executionPriceInTicks: l.executionPriceInTicks,
  });

  return {
    authority: p.authority,
    symbol: p.symbol,
    side: long ? "buy" : "sell",
    numBaseLots: p.numBaseLots,
    minBaseLotsToFill: p.numBaseLots, // all or nothing
    maxPriceInTicks: p.maxPriceInTicks,
    transferAmount: p.transferAmount,
    greaterTrigger: leg(p.upper),
    lessTrigger: leg(p.lower),
    sizePercent: 100,
    flightBuilderAuthority: p.flightBuilderAuthority,
    feePayer: p.feePayer ?? p.authority,
    pdaIndex: p.pdaIndex ?? 0,
    // Deliberately omitted: tpSl (D5), targetLeverage (§4.6), skipTransferToParent,
    // allowCrossAndIsolatedForAsset (semantics UNVERIFIED).
  };
}

export interface CancelConditionalParams {
  authority: string;
  symbol: string;
  conditionalOrderIndex: number;
  executionDirection: ConditionalExecutionDirection;
  /** The bet's isolated subaccount (> 0). */
  traderSubaccountIndex: number;
  traderPdaIndex?: number;
}

/** PLAN §7.3 cash-out step 2: cancel one remaining trigger of an isolated position. */
export function buildCancelConditionalOrderRequest(p: CancelConditionalParams): CancelConditionalOrderRequest {
  assertPubkey("authority", p.authority);
  if (!p.symbol) throw new OrderRequestError("symbol is required");
  assertInt("conditionalOrderIndex", p.conditionalOrderIndex, 0);
  assertInt("traderSubaccountIndex", p.traderSubaccountIndex, 1);
  assertInt("traderPdaIndex", p.traderPdaIndex ?? 0, 0);
  if (p.executionDirection !== "greater_than" && p.executionDirection !== "less_than") {
    throw new OrderRequestError(`executionDirection must be greater_than | less_than`);
  }
  return {
    authority: p.authority,
    traderPdaIndex: p.traderPdaIndex ?? 0,
    symbol: p.symbol,
    conditionalOrderIndex: p.conditionalOrderIndex,
    executionDirection: p.executionDirection,
    isIsolated: true,
    traderSubaccountIndex: p.traderSubaccountIndex,
  };
}

export interface ReduceOnlyCloseParams {
  authority: string;
  symbol: string;
  /** Side of the OPEN position; the close goes the other way. */
  positionSide: "long" | "short";
  /** Full position size q. */
  numBaseLots: number;
  /** From the l2Book walk ± 0.5% (PLAN §7.3 step 3). */
  maxPriceInTicks: number;
  flightBuilderAuthority: string;
  feePayer?: string;
  pdaIndex?: number;
}

/**
 * PLAN §7.3 cash-out step 3: reduce-only isolated market close, all or nothing.
 * Which isolated subaccount the REST route targets is UNVERIFIED (T6); the request has
 * no subaccount field. Server-built isolated routes sweep collateral to the parent by default.
 */
export function buildReduceOnlyCloseRequest(p: ReduceOnlyCloseParams): ReduceOnlyCloseRequest {
  assertPubkey("authority", p.authority);
  assertPubkey("flightBuilderAuthority", p.flightBuilderAuthority);
  if (p.feePayer !== undefined) assertPubkey("feePayer", p.feePayer);
  if (!p.symbol) throw new OrderRequestError("symbol is required");
  assertInt("numBaseLots", p.numBaseLots);
  assertInt("maxPriceInTicks", p.maxPriceInTicks);
  assertInt("pdaIndex", p.pdaIndex ?? 0, 0);
  return {
    authority: p.authority,
    symbol: p.symbol,
    side: p.positionSide === "long" ? "sell" : "buy",
    numBaseLots: p.numBaseLots,
    minBaseLotsToFill: p.numBaseLots,
    maxPriceInTicks: p.maxPriceInTicks,
    isReduceOnly: true,
    transferAmount: 0,
    flightBuilderAuthority: p.flightBuilderAuthority,
    feePayer: p.feePayer ?? p.authority,
    pdaIndex: p.pdaIndex ?? 0,
  };
}
