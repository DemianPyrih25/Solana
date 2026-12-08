/**
 * Spike bet parameters: tiny stakes and tight levels (PLAN §8.5: $5, ±0.6%).
 *
 * Nothing is duplicated here: the §4.2/§4.4/§4.6 math comes from @before/core and the REST request
 * bodies from @before/phoenix (`buildBracketOpenRequest`, `buildCancelConditionalOrderRequest`,
 * `buildReduceOnlyCloseRequest`). This module only picks the spike inputs, wires the two together,
 * and adapts bodies to Rise's request types for sending (null → omitted, optional side spelling).
 */
import {
  DEFAULT_CONFIG,
  hittingTimes,
  liqPrice,
  orderLevels,
  probability,
  size,
  snapPrice,
  usdcToNative,
  type Direction,
  type HittingTimes,
  type MarketParams,
  type OrderLevels,
  type Sizing,
} from "@before/core";
import {
  buildBracketOpenRequest,
  type BracketOpenRequest,
  type ConditionalTriggerRequest as PhxTrigger,
  type MarketParams as PhxMarketParams,
  type PlaceIsolatedMarketOrderRequest as PhxPlaceRequest,
} from "@before/phoenix";
import type {
  ConditionalTriggerRequest as RiseTrigger,
  PlaceIsolatedMarketOrderRequest as RisePlaceRequest,
  PlacePositionConditionalOrderRequest,
} from "@ellipsis-labs/rise";

/** Spike defaults (PLAN §8.5). */
export const SPIKE_STAKE_USD = 5;
export const SPIKE_RANGE_PCT = 0.6;
/** σ per day for the funding horizon when no live estimate is passed (§4.1, SOL ≈ 4.6%). */
export const SPIKE_SIGMA = 0.046;
/** Hard cap so a typo cannot stake more than a spike needs. */
export const SPIKE_MAX_STAKE_USD = 20;
/** Valid-looking placeholder used in dry runs when no --authority is given. Never sent anywhere. */
export const DRY_RUN_AUTHORITY = "DryRunWa11etP1aceho1der1111111111111111111";

/**
 * Side spelling on REST bodies. PLAN §4.6 and @before/phoenix use "buy"/"sell"; the OpenAPI `Side`
 * enum on read routes is "bid"/"ask". Which one the builders accept is recorded in T2.
 */
export type SideStyle = "buysell" | "bidask";

/** @before/phoenix market params → @before/core market params. */
export function coreMarket(m: PhxMarketParams): MarketParams {
  return {
    symbol: m.symbol,
    lot: m.lotSize,
    tick: m.tickUsd,
    maintenance: m.maintenanceFraction,
    maxLeverage: m.maxLeverage,
    takerFee: m.takerFee,
    maxSizeLots: m.tier1MaxSizeBaseLots,
  };
}

export interface SpikeBetInput {
  readonly market: MarketParams;
  readonly direction: Direction;
  readonly mark: number;
  readonly stakeUsd?: number;
  /** Symmetric distance of both levels from mark, in percent. */
  readonly rangePct?: number;
  readonly sigma?: number;
  /** φ_s per day; defaults to the §4.1 floor (0.1%/day). */
  readonly stressedFundingPerDay?: number;
}

export interface SpikeBet {
  readonly symbol: string;
  readonly direction: Direction;
  readonly mark: number;
  readonly stakeUsd: number;
  readonly upper: number;
  readonly lower: number;
  readonly chance: number;
  readonly hitting: HittingTimes;
  readonly sizing: Sizing;
  readonly levels: OrderLevels;
  /** `transferAmount`: stake in native USDC (1e6, UNVERIFIED Q6). */
  readonly transferAmount: bigint;
}

export function planSpikeBet(input: SpikeBetInput): SpikeBet {
  const stakeUsd = input.stakeUsd ?? SPIKE_STAKE_USD;
  const rangePct = input.rangePct ?? SPIKE_RANGE_PCT;
  if (!(stakeUsd > 0 && stakeUsd <= SPIKE_MAX_STAKE_USD)) {
    throw new RangeError(`Spike stake must be in (0, ${SPIKE_MAX_STAKE_USD}] USD, got ${stakeUsd}.`);
  }
  if (!(rangePct >= 0.5 && rangePct <= 5)) {
    throw new RangeError(`Spike range must be 0.5–5% (minimum distance 0.5%, §4.3), got ${rangePct}.`);
  }
  const { market, direction, mark } = input;
  const upper = snapPrice(mark * (1 + rangePct / 100), market.tick);
  const lower = snapPrice(mark * (1 - rangePct / 100), market.tick);
  const hitting = hittingTimes(mark, upper, lower, input.sigma ?? SPIKE_SIGMA);
  const sizing = size({
    direction,
    mark,
    upper,
    lower,
    stake: stakeUsd,
    market,
    horizonDays: hitting.p90,
    stressedFundingPerDay: input.stressedFundingPerDay ?? DEFAULT_CONFIG.fundingFloorPerDay,
  });
  if (!sizing.ok) {
    throw new Error(
      `Refusing: §4.4 liquidation check failed (liq after funding ${sizing.liqAfterFunding} vs bound ${sizing.liqBound}, lots ${sizing.lots}).`,
    );
  }
  const levels = orderLevels({
    direction,
    upper,
    lower,
    lots: sizing.lots,
    worstEntry: sizing.worstEntry,
    bankruptcy: sizing.bankruptcy,
    tick: market.tick,
  });
  return {
    symbol: market.symbol,
    direction,
    mark,
    stakeUsd,
    upper,
    lower,
    chance: probability(mark, upper, lower, direction),
    hitting,
    sizing,
    levels,
    transferAmount: usdcToNative(stakeUsd),
  };
}

export interface RequestContext {
  readonly authority: string;
  readonly builderAuthority: string;
}

/** §4.6 bracket open body, built by @before/phoenix from the @before/core levels. */
export function openBody(bet: SpikeBet, ctx: RequestContext): BracketOpenRequest {
  const leg = (l: OrderLevels["greaterTrigger"]) => ({
    triggerPriceInTicks: l.triggerTicks,
    executionPriceInTicks: l.executionTicks,
  });
  return buildBracketOpenRequest({
    authority: ctx.authority,
    symbol: bet.symbol,
    direction: bet.direction === "up" ? "up_first" : "down_first",
    numBaseLots: bet.levels.numBaseLots,
    maxPriceInTicks: bet.levels.entryLimitTicks,
    transferAmount: Number(bet.transferAmount),
    upper: leg(bet.levels.greaterTrigger),
    lower: leg(bet.levels.lessTrigger),
    flightBuilderAuthority: ctx.builderAuthority,
  });
}

/**
 * T4 variant: the same body with the entry limit 1% on the wrong side of mark, so the all-or-none
 * IOC cannot fill. Built after the phoenix builder (which rejects such limits by design).
 */
export function noFillBody(bet: SpikeBet, body: BracketOpenRequest, tick: number): BracketOpenRequest {
  const away = bet.direction === "up" ? bet.mark * 0.99 : bet.mark * 1.01;
  return { ...body, maxPriceInTicks: Math.round(away / tick) };
}

export function sideString(side: string, style: SideStyle): string {
  if (style === "buysell") return side;
  if (side === "buy") return "bid";
  if (side === "sell") return "ask";
  return side;
}

function dropNulls<T extends object>(value: T): { [K in keyof T]: Exclude<T[K], null> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], null>;
  };
}

function riseTrigger(t: PhxTrigger | null | undefined, style: SideStyle): RiseTrigger | undefined {
  if (t === null || t === undefined) return undefined;
  return { ...dropNulls(t), side: sideString(t.side, style) };
}

/** Adapt a @before/phoenix place body to Rise's request type for `client.api.orders()`. */
export function toRisePlaceRequest(body: PhxPlaceRequest, style: SideStyle): RisePlaceRequest {
  const { greaterTrigger, lessTrigger, tpSl, sizePercent, ...rest } = body;
  if (tpSl !== undefined && tpSl !== null) throw new Error("tpSl is never used (PLAN D5).");
  const out: RisePlaceRequest = { ...dropNulls(rest), side: sideString(body.side, style) };
  const g = riseTrigger(greaterTrigger, style);
  const l = riseTrigger(lessTrigger, style);
  if (g) out.greaterTrigger = g;
  if (l) out.lessTrigger = l;
  if (sizePercent === 100) out.sizePercent = 100;
  return out;
}

/** Path B bracket: `POST /v1/ix/place-position-conditional-order` for an isolated subaccount. */
export function positionBracketRequest(
  body: BracketOpenRequest,
  traderSubaccountIndex: number,
  style: SideStyle,
): PlacePositionConditionalOrderRequest {
  return {
    authority: body.authority,
    feePayer: body.feePayer ?? body.authority,
    traderPdaIndex: 0,
    traderSubaccountIndex,
    isIsolated: true,
    symbol: body.symbol,
    greaterTrigger: riseTrigger(body.greaterTrigger, style) ?? null,
    lessTrigger: riseTrigger(body.lessTrigger, style) ?? null,
    sizePercent: 100,
    flightBuilderAuthority: body.flightBuilderAuthority ?? null,
  };
}

/** Our §4.4 liquidation price for this bet at a given entry, without funding drain (T1/T7 comparisons). */
export function oursAt(bet: SpikeBet, entry: number, maintenance: number): number {
  return liqPrice({
    direction: bet.direction,
    entry,
    size: bet.sizing.size,
    stake: bet.stakeUsd,
    fee: bet.sizing.fee,
    maintenance,
  });
}

/** One-paragraph human summary printed before any request. */
export function describeBet(bet: SpikeBet): string {
  const s = bet.sizing;
  const dir = bet.direction === "up" ? "UP first (long)" : "DOWN first (short)";
  return [
    `${bet.symbol} ${dir}: mark $${bet.mark}, levels $${bet.upper} / $${bet.lower}, stake $${bet.stakeUsd}`,
    `chance ${(bet.chance * 100).toFixed(1)}% · median settle ${(bet.hitting.median * 24).toFixed(2)} h · H(p90) ${(bet.hitting.p90 * 24).toFixed(2)} h`,
    `lots ${s.lots} (q ${s.size}) · notional@worst $${s.notionalWorst.toFixed(2)} · ${(s.notionalWorst / bet.stakeUsd).toFixed(1)}x · binding ${s.binding}`,
    `liq@entry $${s.liqAtEntry.toFixed(4)} · liq after stressed funding $${s.liqAfterFunding.toFixed(4)} (bound $${s.liqBound.toFixed(4)}) · bankruptcy $${s.bankruptcy.toFixed(4)}`,
    `entry limit ${bet.levels.entryLimitTicks} ticks · TP ${bet.levels.takeProfit.triggerTicks}→${bet.levels.takeProfit.executionTicks} · SL ${bet.levels.stopLoss.triggerTicks}→${bet.levels.stopLoss.executionTicks} (trigger→execution ticks)`,
  ].join("\n");
}
