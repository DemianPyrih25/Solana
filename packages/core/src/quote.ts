/**
 * quote(): the full PLAN §4 output for one bet request (used by `POST /api/quote`, §7.4,
 * and by simulation mode). Mirrors Appendix A `bet()` and adds snapping (§4.3.1), order ticks
 * (§4.6), guards (§4.3) and the minimum stake.
 */
import { evaluateGuards, isBlocked, levelsCrossed, minStake, DEFAULT_GUARDS, type GuardConfig, type GuardIssue } from "./guards";
import { hittingTimes, type HittingTimes } from "./hitting";
import { orderLevels, type OrderLevels } from "./orders";
import { outcomes, type Outcomes } from "./outcomes";
import { distances, probability } from "./probability";
import { lotRuleMinStake, sizeWithRetry, type LiquidationRetry, type Sizing } from "./sizing";
import { ceilTicks, floorTicks, fromTicks, snapPrice, toTicks } from "./snap";
import { DEFAULT_CONFIG, stressedFunding, type BetConfig, type Direction, type MarketParams, type MarketState } from "./types";

export interface QuoteInput {
  readonly direction: Direction;
  readonly upper: number;
  readonly lower: number;
  /** Stake C in USDC. */
  readonly stake: number;
  readonly market: MarketParams;
  readonly state: MarketState;
  readonly config?: BetConfig;
  readonly guards?: GuardConfig;
  /** Operator allow-list (D13). */
  readonly canary?: boolean;
  /** Snap levels to the tick first (§4.3.1). Default true; golden tests turn it off. */
  readonly snapLevels?: boolean;
  /** Compute the "widen to ≥ X%" hint when the cost guard blocks. Default true. */
  readonly suggestWiden?: boolean;
  /**
   * §4.4 check 3 (N ← shrink·N while the liquidation check fails), e.g. {@link PLAN_LIQUIDATION_RETRY}.
   * Default: none (Appendix A sizing, as in the goldens).
   */
  readonly liquidationRetry?: LiquidationRetry;
}

export interface Quote {
  readonly kind: "quote";
  readonly symbol: string;
  readonly direction: Direction;
  readonly mark: number;
  /** Levels after snapping, and their ticks. */
  readonly upper: number;
  readonly lower: number;
  readonly upperTicks: number;
  readonly lowerTicks: number;
  readonly stake: number;
  readonly distances: ReturnType<typeof distances>;
  /** Chance of the target first, "Chance (from price distance)" (§4.2, D3). Gross. */
  readonly chance: number;
  readonly timing: HittingTimes;
  readonly funding: { readonly spotPerDay: number; readonly stressedPerDay: number; readonly horizonDays: number };
  readonly sizing: Sizing;
  /** N at mark = q·P0 and leverage N/C (drawer only). */
  readonly notional: number;
  readonly leverage: number;
  readonly outcomes: Outcomes;
  readonly orders: OrderLevels;
  /** SL execution limit as a price (ticks·tick). */
  readonly slExecutionPrice: number;
  /** Overhead π − P in probability points (internal, §4.3.4). */
  readonly overheadPts: number;
  /** Symmetric distance (percent) that clears the cost block, when that block fired and it exists. */
  readonly widenToPct?: number;
  readonly minStake: number;
  readonly lotRuleMinStake: number;
  readonly issues: readonly GuardIssue[];
  readonly blocked: boolean;
}

export interface QuoteRejected {
  readonly kind: "rejected";
  readonly issues: readonly GuardIssue[];
}

export type QuoteResult = Quote | QuoteRejected;

function validate(i: QuoteInput, upper: number, lower: number): GuardIssue[] {
  const bad: string[] = [];
  const pos = (x: number) => Number.isFinite(x) && x > 0;
  if (!pos(i.state.mark)) bad.push("mark");
  if (!pos(upper) || !pos(lower)) bad.push("levels");
  if (!pos(i.stake)) bad.push("stake");
  if (!pos(i.state.sigma)) bad.push("sigma");
  if (!Number.isFinite(i.state.fundingPerDay) || !Number.isFinite(i.state.funding7dMaxPerDay)) bad.push("funding");
  if (!pos(i.market.tick) || !pos(i.market.lot) || !pos(i.market.maxLeverage)) bad.push("market");
  if (bad.length > 0) {
    return [{ code: "INVALID_INPUT", severity: "block", message: `Invalid quote input: ${bad.join(", ")}` }];
  }
  if (levelsCrossed(i.state.mark, upper, lower)) {
    return [{ code: "LEVEL_CROSSED", severity: "block", message: "Price is already past one of your levels. Pick new levels." }];
  }
  return [];
}

/** Core computation without guards (both the quote and the widen search use it). */
function compute(i: QuoteInput, upper: number, lower: number) {
  const config = i.config ?? DEFAULT_CONFIG;
  const { market, state } = i;
  const P0 = state.mark;
  const chance = probability(P0, upper, lower, i.direction);
  const timing = hittingTimes(P0, upper, lower, state.sigma);
  const phiS = stressedFunding(state, config);
  const sizing = sizeWithRetry({
    direction: i.direction, mark: P0, upper, lower, stake: i.stake, market,
    horizonDays: timing.p90, stressedFundingPerDay: phiS, config,
  }, i.liquidationRetry);
  const out = outcomes({
    direction: i.direction, upper, lower, stake: i.stake, size: sizing.size, fillPrice: P0,
    fee: sizing.fee, fundingPerDay: state.fundingPerDay, meanIfUp: timing.meanIfUp,
    meanIfDown: timing.meanIfDown, chance, tick: market.tick, config,
  });
  return { config, chance, timing, phiS, sizing, out };
}

/**
 * Smallest symmetric distance ±x (percent, rounded up to 0.1) whose overhead is at most
 * `maxOverheadPts`, for the "Too close for SOL: widen to ≥ X%" copy (§4.3.4). Bisection on
 * [min distance, max distance]; overhead falls as the range widens (up to lot rounding).
 *
 * With snapping on (the default), each candidate is priced at levels snapped INWARD to the tick
 * (floor U, ceil L), the worst case for a client that rounds the hint to the tick, and the rounded
 * answer is stepped up by 0.1 % until it really clears (lot flooring makes overhead slightly
 * non-monotonic).
 */
export function minSymmetricDistancePct(i: QuoteInput, maxOverheadPts: number): number | undefined {
  const g = i.guards ?? DEFAULT_GUARDS;
  const P0 = i.state.mark;
  const tick = i.market.tick;
  const snap = (i.snapLevels ?? true) && tick > 0;
  const overhead = (x: number) => {
    const U = snap ? fromTicks(floorTicks(P0 * (1 + x), tick), tick) : P0 * (1 + x);
    const L = snap ? fromTicks(ceilTicks(P0 * (1 - x), tick), tick) : P0 * (1 - x);
    if (!(U > P0 && L < P0)) return Number.POSITIVE_INFINITY;
    const c = compute(i, U, L);
    return c.sizing.lots > 0 && c.out.win > 0 && c.out.loss > 0 ? (c.out.impliedPrice - c.chance) * 100 : Number.POSITIVE_INFINITY;
  };
  let lo = g.minDistance;
  let hi = g.maxDistance;
  if (overhead(hi) > maxOverheadPts) return undefined;
  if (overhead(lo) <= maxOverheadPts) return Math.ceil(lo * 1000 - 1e-9) / 10;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (overhead(mid) > maxOverheadPts) lo = mid;
    else hi = mid;
  }
  let pct = Math.ceil(hi * 1000 - 1e-9) / 10;
  for (let k = 0; k < 10 && overhead(pct / 100) > maxOverheadPts && pct < g.maxDistance * 100; k++) {
    pct = Math.round(pct * 10 + 1) / 10;
  }
  return pct;
}

/** Full §4 quote. Never throws for user input: invalid or crossed levels return `kind: "rejected"`. */
export function quote(i: QuoteInput): QuoteResult {
  const snap = i.snapLevels ?? true;
  const tick = i.market.tick;
  const upper = snap ? snapPrice(i.upper, tick) : i.upper;
  const lower = snap ? snapPrice(i.lower, tick) : i.lower;
  const rejected = validate(i, upper, lower);
  if (rejected.length > 0) return { kind: "rejected", issues: rejected };

  const guardCfg = i.guards ?? DEFAULT_GUARDS;
  const { config, chance, timing, phiS, sizing, out } = compute(i, upper, lower);
  const P0 = i.state.mark;
  const notional = sizing.size * P0;
  const leverage = notional / i.stake;
  const overheadPts = (out.impliedPrice - chance) * 100;
  const lotMin = lotRuleMinStake(sizing, i.market.lot, guardCfg.minLots);
  const orders = orderLevels({
    direction: i.direction, upper, lower, lots: sizing.lots, worstEntry: sizing.worstEntry,
    bankruptcy: sizing.bankruptcy, tick, config,
  });

  const needsWiden = (i.suggestWiden ?? true) && !i.canary && overheadPts > guardCfg.costBlockPts;
  const widenToPct = needsWiden ? minSymmetricDistancePct(i, guardCfg.costBlockPts) : undefined;
  const issues = evaluateGuards({
    symbol: i.market.symbol, mark: P0, upper, lower, stake: i.stake, overheadPts, win: out.win, loss: out.loss,
    horizonDays: timing.p90, lots: sizing.lots, leverage, maxLeverage: i.market.maxLeverage,
    liquidationOk: sizing.ok, lotRuleMinStake: lotMin,
    ...(widenToPct !== undefined ? { widenToPct } : {}),
    ...(i.canary !== undefined ? { canary: i.canary } : {}),
  }, guardCfg);

  return {
    kind: "quote",
    symbol: i.market.symbol,
    direction: i.direction,
    mark: P0,
    upper,
    lower,
    upperTicks: toTicks(upper, tick),
    lowerTicks: toTicks(lower, tick),
    stake: i.stake,
    distances: distances(P0, upper, lower),
    chance,
    timing,
    funding: { spotPerDay: i.state.fundingPerDay, stressedPerDay: phiS, horizonDays: timing.p90 },
    sizing,
    notional,
    leverage,
    outcomes: out,
    orders,
    slExecutionPrice: orders.stopLoss.executionTicks * tick,
    overheadPts,
    ...(widenToPct !== undefined ? { widenToPct } : {}),
    minStake: minStake(lotMin, i.canary ?? false, guardCfg),
    lotRuleMinStake: lotMin,
    issues,
    blocked: isBlocked(issues),
  };
}
