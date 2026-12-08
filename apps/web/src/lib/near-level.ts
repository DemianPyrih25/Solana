/**
 * "Near target" / "Near floor" (user item 9): one rule for every badge and the server watchdog.
 *
 * A level is "near" when the live price is within 2 % of it, measured relative to the level:
 * |price − level| / level ≤ 2 %. When both levels are that close (a narrow bet), the closer one wins;
 * a tie goes to the target. No live price → no badge from price (callers may still show the server's
 * own NEAR_* status, which the watchdog computes with this same function).
 */

/** 2 %: relative distance |price − level| / level. */
export const NEAR_LEVEL_PCT = 0.02;

export type NearLevel = "target" | "floor";

/** |price − level| / level (Infinity for a missing or non-positive input). */
export function levelDistance(price: number | null | undefined, level: number): number {
  if (price == null || !(price > 0) || !(level > 0) || !Number.isFinite(price)) return Number.POSITIVE_INFINITY;
  return Math.abs(price - level) / level;
}

/** Which level the live price is near, if any (see the rule above). */
export function nearLevel(price: number | null | undefined, target: number, floor: number, pct: number = NEAR_LEVEL_PCT): NearLevel | null {
  const dT = levelDistance(price, target);
  const dF = levelDistance(price, floor);
  // 1e-12: "exactly 2 %" stays near despite float noise (68.6 vs 70 → 0.020000000000000018).
  if (Math.min(dT, dF) > pct + 1e-12) return null;
  return dF < dT ? "floor" : "target";
}

/** Same, from a bet's direction and levels (target = upper for "up", lower for "down"). */
export function nearLevelOf(
  bet: { readonly direction: "up" | "down"; readonly upper: number; readonly lower: number },
  price: number | null | undefined,
  pct: number = NEAR_LEVEL_PCT,
): NearLevel | null {
  const up = bet.direction === "up";
  return nearLevel(price, up ? bet.upper : bet.lower, up ? bet.lower : bet.upper, pct);
}

export const NEAR_LABEL: Readonly<Record<NearLevel, string>> = { target: "Near target", floor: "Near floor" };

/**
 * The badge an open bet shows: from the LIVE price with the rule above; the server's NEAR_TARGET /
 * NEAR_STOP status (same rule, computed by the watchdog) only while no live price is known, so a
 * stale status never keeps a badge up after the price moved away. Settled / other states: none.
 */
export function nearBadgeOf(bet: {
  readonly status: string;
  readonly direction: "up" | "down";
  readonly upper: number;
  readonly lower: number;
  readonly mark?: number | null;
}): NearLevel | null {
  if (bet.status !== "OPEN" && bet.status !== "NEAR_TARGET" && bet.status !== "NEAR_STOP") return null;
  if (bet.mark != null && bet.mark > 0) return nearLevelOf(bet, bet.mark);
  return bet.status === "NEAR_TARGET" ? "target" : bet.status === "NEAR_STOP" ? "floor" : null;
}
