/**
 * Order price levels in ticks (PLAN §4.6). Pure math only: `packages/phoenix` maps these onto
 * the REST request fields (`maxPriceInTicks`, `greaterTrigger`, `lessTrigger`, …).
 */
import { ceilTicks, floorTicks, toTicks } from "./snap";
import { DEFAULT_CONFIG, type BetConfig, type Direction } from "./types";

/** SL limit stays this far inside bankruptcy: ceil(P_bk·1.001) long, floor(P_bk·0.999) short (§4.6). */
export const BANKRUPTCY_MARGIN = 0.001;

export type Side = "buy" | "sell";

export interface TriggerLeg {
  readonly side: Side;
  readonly triggerTicks: number;
  readonly executionTicks: number;
}

export interface OrderLevels {
  readonly side: Side;
  readonly numBaseLots: number;
  /** `maxPriceInTicks`: ceil(P_in/tick) long, floor(P_in/tick) short (short semantics Q6 UNVERIFIED). */
  readonly entryLimitTicks: number;
  /** Take profit: at U for long, at L for short. */
  readonly takeProfit: TriggerLeg;
  /** Stop loss: at L for long, at U for short; execution clamped at bankruptcy. */
  readonly stopLoss: TriggerLeg;
  /** `greaterTrigger` = the leg at U, `lessTrigger` = the leg at L. */
  readonly greaterTrigger: TriggerLeg;
  readonly lessTrigger: TriggerLeg;
}

/**
 * SL execution limit in ticks (§4.6, Appendix A `sl`), clamped so a stop fill can never be
 * beyond bankruptcy:
 * long  max(floor(L·(1−band)/tick), ceil(P_bk·1.001/tick));
 * short min(ceil(U·(1+band)/tick), floor(P_bk·0.999/tick)).
 */
export function slExecutionTicks(
  direction: Direction,
  stopLevel: number,
  bankruptcyPrice: number,
  tick: number,
  slBand: number = DEFAULT_CONFIG.slBand,
): number {
  return direction === "up"
    ? Math.max(floorTicks(stopLevel * (1 - slBand), tick), ceilTicks(bankruptcyPrice * (1 + BANKRUPTCY_MARGIN), tick))
    : Math.min(ceilTicks(stopLevel * (1 + slBand), tick), floorTicks(bankruptcyPrice * (1 - BANKRUPTCY_MARGIN), tick));
}

/** SL execution limit as a price (ticks·tick). */
export function slExecution(
  direction: Direction,
  stopLevel: number,
  bankruptcyPrice: number,
  tick: number,
  slBand: number = DEFAULT_CONFIG.slBand,
): number {
  return slExecutionTicks(direction, stopLevel, bankruptcyPrice, tick, slBand) * tick;
}

/** TP execution limit in ticks (§4.6): floor(U·0.995/tick) long, ceil(L·1.005/tick) short. */
export function tpExecutionTicks(direction: Direction, targetLevel: number, tick: number, tpBand: number = DEFAULT_CONFIG.tpBand): number {
  return direction === "up" ? floorTicks(targetLevel * (1 - tpBand), tick) : ceilTicks(targetLevel * (1 + tpBand), tick);
}

/** Entry limit `maxPriceInTicks` (§4.6). */
export function entryLimitTicks(direction: Direction, worstEntry: number, tick: number): number {
  return direction === "up" ? ceilTicks(worstEntry, tick) : floorTicks(worstEntry, tick);
}

export interface OrderLevelsInput {
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  readonly lots: number;
  readonly worstEntry: number;
  readonly bankruptcy: number;
  readonly tick: number;
  readonly config?: BetConfig;
}

/** All tick-level order parameters for one bet (§4.6). */
export function orderLevels(i: OrderLevelsInput): OrderLevels {
  const config = i.config ?? DEFAULT_CONFIG;
  const upT = toTicks(i.upper, i.tick);
  const loT = toTicks(i.lower, i.tick);
  const long = i.direction === "up";
  const exitSide: Side = long ? "sell" : "buy";
  const takeProfit: TriggerLeg = {
    side: exitSide,
    triggerTicks: long ? upT : loT,
    executionTicks: tpExecutionTicks(i.direction, long ? i.upper : i.lower, i.tick, config.tpBand),
  };
  const stopLoss: TriggerLeg = {
    side: exitSide,
    triggerTicks: long ? loT : upT,
    executionTicks: slExecutionTicks(i.direction, long ? i.lower : i.upper, i.bankruptcy, i.tick, config.slBand),
  };
  return {
    side: long ? "buy" : "sell",
    numBaseLots: i.lots,
    entryLimitTicks: entryLimitTicks(i.direction, i.worstEntry, i.tick),
    takeProfit,
    stopLoss,
    greaterTrigger: long ? takeProfit : stopLoss,
    lessTrigger: long ? stopLoss : takeProfit,
  };
}
