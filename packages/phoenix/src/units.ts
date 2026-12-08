/**
 * Unit conversions between Phoenix wire values and the floats `@before/core` uses
 * (PLAN §4.1). Floats are for display and sizing; on-chain values stay integers.
 */
import type { ExchangeMarketConfig, FundingRatePoint, TokenAmount } from "./types";

/** USDC has 6 decimals: one quote lot = 1e-6 USD. */
export const QUOTE_LOTS_PER_USD = 1_000_000;

export interface MarketUnits {
  /** USD per tick per 1 base unit, e.g. SOL 0.01. */
  tickUsd: number;
  /** Base units per base lot, e.g. SOL 0.01. */
  lotSize: number;
}

/**
 * tickSize is "quote lots per base lot per tick". Per 1 base unit:
 *   tickUsd = tickSize / 1e6 × 10^baseLotsDecimals
 * SOL 100/2 → $0.01, ETH 100/3 → $0.1, BTC 100/4 → $1 (matches PLAN §4.1 and Rise
 * `ticksToUsdWithMarketParams`, see rise.test.ts).
 */
export function marketUnits(market: Pick<ExchangeMarketConfig, "tickSize" | "baseLotsDecimals">): MarketUnits {
  const scale = 10 ** market.baseLotsDecimals;
  return {
    tickUsd: roundSig((market.tickSize * scale) / QUOTE_LOTS_PER_USD),
    lotSize: roundSig(1 / scale),
  };
}

export type Rounding = "floor" | "ceil" | "nearest";

/** USD price → integer ticks. Tolerates float noise (61.000000000001 → 6100 ticks). */
export function priceToTicks(priceUsd: number, tickUsd: number, rounding: Rounding = "nearest"): number {
  if (!(priceUsd > 0) || !(tickUsd > 0)) throw new RangeError(`priceToTicks: bad input ${priceUsd} / ${tickUsd}`);
  const raw = roundSig(priceUsd / tickUsd, 12);
  const ticks = rounding === "floor" ? Math.floor(raw) : rounding === "ceil" ? Math.ceil(raw) : Math.round(raw);
  if (!Number.isSafeInteger(ticks)) throw new RangeError(`priceToTicks: ${ticks} is not a safe integer`);
  return ticks;
}

export function ticksToPrice(ticks: number | string, tickUsd: number): number {
  return roundSig(Number(ticks) * tickUsd);
}

/** Native USDC (6 decimals) for a USD amount, rounded down to the micro-dollar. */
export function usdToNativeUsdc(usd: number): number {
  if (!(usd >= 0)) throw new RangeError(`usdToNativeUsdc: bad amount ${usd}`);
  return Math.floor(roundSig(usd * QUOTE_LOTS_PER_USD, 12));
}

/** Parses a decimal string from the API; throws on garbage instead of returning NaN. */
export function parseDecimal(value: string | number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new TypeError(`Not a finite decimal: ${JSON.stringify(value)}`);
  return n;
}

/** Trader-state margin amount → float (uses `value / 10^decimals`; `ui` is the same rounded). */
export function tokenAmountToNumber(amount: TokenAmount): number {
  return amount.value / 10 ** amount.decimals;
}

/**
 * Normalizes API timestamps to Unix ms. Accepts Unix seconds or ms (number or numeric
 * string) and ISO 8601 strings. Numbers below 1e12 are treated as seconds.
 */
export function toEpochMs(ts: number | string): number {
  if (typeof ts === "number" || /^\d+(\.\d+)?$/.test(ts)) {
    const n = Number(ts);
    return n < 1e12 ? n * 1000 : n;
  }
  const ms = Date.parse(ts);
  if (Number.isNaN(ms)) throw new TypeError(`Unrecognized timestamp: ${ts}`);
  return ms;
}

/**
 * Funding as a fraction of notional per day (PLAN §4.1 φ):
 *   φ = fundingRatePercentage / 100 × (86400 / fundingIntervalSeconds)
 * Positive means longs pay. SOL 0.0013 %/h → 0.000312/day (≈ 0.03 %/day).
 */
export function fundingPerDay(fundingRatePercentage: string | number, fundingIntervalSeconds = 3600): number {
  return (parseDecimal(fundingRatePercentage) / 100) * (86_400 / fundingIntervalSeconds);
}

/** Max |φ| per day over a window of funding points (PLAN §4.1 φ_s input). */
export function maxAbsFundingPerDay(points: readonly FundingRatePoint[], fundingIntervalSeconds = 3600): number {
  return points.reduce((m, p) => Math.max(m, Math.abs(fundingPerDay(p.fundingRatePercentage, fundingIntervalSeconds))), 0);
}

/** Rounds away binary float noise (e.g. 0.1 + 0.2) without changing meaningful digits. */
function roundSig(x: number, digits = 12): number {
  return Number.parseFloat(x.toPrecision(digits));
}
