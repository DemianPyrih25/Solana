/**
 * Chance of hitting the target first (PLAN §1.4, §4.2, D3).
 *
 * For a driftless price with continuous paths, P(touch U before L) = (P0 − L)/(U − L).
 * Gross: fees and funding go into the get-back amounts, never into P.
 */
import type { Direction } from "./types";

/** P_up = (P0 − L)/(U − L) for "up first"; P_down = (U − P0)/(U − L) for "down first" (§4.2). */
export function probability(mark: number, upper: number, lower: number, direction: Direction): number {
  if (!(upper > lower)) throw new RangeError("probability: upper must be above lower");
  return direction === "up" ? (mark - lower) / (upper - lower) : (upper - mark) / (upper - lower);
}

/**
 * Live chance while a bet is open: same P with P0 := current mark (§4.2), clamped to [0, 1]
 * because the mark can sit past a level for a moment before the trigger fires (§4.9 TRIGGER_STUCK).
 */
export function liveChance(mark: number, upper: number, lower: number, direction: Direction): number {
  return Math.min(1, Math.max(0, probability(mark, upper, lower, direction)));
}

/** Distances a = (U−P0)/P0, b = (P0−L)/P0 and log distances α, β, w = α+β (§4.1). */
export function distances(mark: number, upper: number, lower: number) {
  const alpha = Math.log(upper / mark);
  const beta = Math.log(mark / lower);
  return {
    a: (upper - mark) / mark,
    b: (mark - lower) / mark,
    alpha,
    beta,
    w: alpha + beta,
  };
}
