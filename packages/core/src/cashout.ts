/**
 * Cash-out value and hold value for an open bet (PLAN §4.7).
 *
 * Shown side by side as "Cash out now: $V" and "Expected if you hold: $Hold". At t0 the gap
 * V − Hold equals expected remaining funding + E[exit fee + slippage at settlement] − (exit fee +
 * slippage now); cash-out is slightly above hold because holding still costs funding and fees.
 */
import { hittingTimes } from "./hitting";
import { outcomes, type Outcomes } from "./outcomes";
import { liveChance } from "./probability";
import { DEFAULT_CONFIG, type BetConfig, type Direction } from "./types";

export interface CashOutInput {
  readonly direction: Direction;
  /** Isolated collateral now (after paid fees and settled funding), from trader state. */
  readonly collateral: number;
  /** Unsettled funding owed by this position (positive = owed; longs owe when φ > 0). */
  readonly unsettledFunding: number;
  /** Position size q. */
  readonly size: number;
  /** Actual entry fill price. */
  readonly fillPrice: number;
  /** VWAP of the closing order from an l2Book walk (sell for long, buy for short). */
  readonly exitVwap: number;
  /** Fee per side f. */
  readonly fee: number;
}

/** V = collateral − unsettled funding + sign·q·(VWAP_exit − P_fill) − f·q·VWAP_exit (§4.7). */
export function cashOut(i: CashOutInput): number {
  const sign = i.direction === "up" ? 1 : -1;
  return i.collateral - i.unsettledFunding + sign * i.size * (i.exitVwap - i.fillPrice) - i.fee * i.size * i.exitVwap;
}

export interface HoldInput {
  readonly direction: Direction;
  /** Current mark (the live chance and remaining hitting times start here). */
  readonly mark: number;
  readonly upper: number;
  readonly lower: number;
  /** Original stake C. */
  readonly stake: number;
  readonly size: number;
  /** Actual entry fill price. */
  readonly fillPrice: number;
  readonly fee: number;
  /** Spot funding φ per day (longs pay when > 0). */
  readonly fundingPerDay: number;
  /** Daily volatility σ for the remaining hitting times. */
  readonly sigma: number;
  /** Funding paid or owed so far (positive = cost); 0 right after the fill. */
  readonly fundingSoFar?: number;
  readonly config?: BetConfig;
}

export interface HoldValue {
  /** Hold = P_live·R_win,rem + (1 − P_live)·R_lose,rem. */
  readonly value: number;
  readonly chance: number;
  /** Outcomes with remaining expected funding from the current mark. */
  readonly remaining: Outcomes;
}

/**
 * Hold = P_live·R_win,rem + (1 − P_live)·R_lose,rem (§4.7). R_*,rem use the remaining expected
 * funding from the current mark (hitting times at the mark) on the entry notional q·P_fill,
 * which is how the §4.8 cash-out table is computed.
 */
export function holdValue(i: HoldInput): HoldValue {
  const config = i.config ?? DEFAULT_CONFIG;
  const chance = liveChance(i.mark, i.upper, i.lower, i.direction);
  // Past a level (trigger about to fire / stuck, §4.9): no remaining time, chance is 0 or 1.
  const inside = i.mark > i.lower && i.mark < i.upper;
  const t = inside ? hittingTimes(i.mark, i.upper, i.lower, i.sigma) : { meanIfUp: 0, meanIfDown: 0 };
  const remaining = outcomes({
    direction: i.direction,
    upper: i.upper,
    lower: i.lower,
    stake: i.stake,
    size: i.size,
    fillPrice: i.fillPrice,
    fee: i.fee,
    fundingPerDay: i.fundingPerDay,
    meanIfUp: t.meanIfUp,
    meanIfDown: t.meanIfDown,
    chance,
    sunkCost: i.fundingSoFar ?? 0,
    config,
  });
  return {
    value: chance * remaining.getBackIfTarget + (1 - chance) * remaining.getBackIfStop,
    chance,
    remaining,
  };
}

/** Expected exit VWAP for display when no book walk is available: mark ∓ slippage (§4.8 table: 2 bps). */
export function estimatedExitVwap(direction: Direction, mark: number, slippage: number = DEFAULT_CONFIG.tpSlippage): number {
  return direction === "up" ? mark * (1 - slippage) : mark * (1 + slippage);
}
