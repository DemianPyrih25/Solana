/**
 * Tick and unit conversions (PLAN §4.1, §4.3.1, §4.6).
 *
 * On-chain values are integers: prices in ticks, sizes in base lots, USDC in native units
 * (6 decimals; Q6 UNVERIFIED). The float helpers here only exist to display snapped prices.
 */

/** Slack for floor/ceil so that 55.1/0.01 = 5509.999… still floors to 5510. */
const TICK_EPS = 1e-9;

/** Number of decimals needed to print a tick size exactly (0.01 → 2, 1 → 0). */
export function tickDecimals(tick: number): number {
  let d = 0;
  while (d < 12 && Math.abs(Math.round(tick * 10 ** d) - tick * 10 ** d) > 1e-9) d++;
  return d;
}

/** Nearest tick: ticks = round(price/tickUsd) (§4.3.1). */
export function toTicks(price: number, tick: number): number {
  return Math.round(price / tick);
}

/** Price of an integer tick count, rounded to the tick's decimals for clean display. */
export function fromTicks(ticks: number, tick: number): number {
  return Number((ticks * tick).toFixed(tickDecimals(tick)));
}

/** Largest tick count ≤ price/tick (tolerant to float noise). */
export function floorTicks(price: number, tick: number): number {
  return Math.floor(price / tick + TICK_EPS);
}

/** Smallest tick count ≥ price/tick (tolerant to float noise). */
export function ceilTicks(price: number, tick: number): number {
  return Math.ceil(price / tick - TICK_EPS);
}

/** Snap a level to the nearest tick (§4.3.1). Recompute everything from the snapped value. */
export function snapPrice(price: number, tick: number): number {
  return fromTicks(toTicks(price, tick), tick);
}

/** Drag-UI "nice" steps (§4.3.1): SOL $0.10, ETH $1, BTC $10; fine mode = 1 tick. */
export const NICE_STEPS: Readonly<Record<string, number>> = Object.freeze({ SOL: 0.1, ETH: 1, BTC: 10 });

/** Snap to a nice step (falls back to the tick when the symbol has none, or in fine mode). */
export function snapToStep(price: number, symbol: string, tick: number, fine = false): number {
  const step = fine ? tick : (NICE_STEPS[symbol] ?? tick);
  return snapPrice(Math.round(price / step) * step, tick);
}

const USDC_DECIMALS = 6;

/** USDC → native units as bigint (`transferAmount` = C·1e6, §4.1, §4.6). Rounds to the micro-dollar. */
export function usdcToNative(amount: number): bigint {
  if (!Number.isFinite(amount)) throw new RangeError("usdcToNative: amount must be finite");
  return BigInt(Math.round(amount * 10 ** USDC_DECIMALS));
}

/** Native USDC units → dollars (display only). */
export function nativeToUsdc(native: bigint): number {
  return Number(native) / 10 ** USDC_DECIMALS;
}
