/**
 * Groupings of the §4.9 settlement states used by queries (feed, proof, stats, reconcile).
 */
import type { BetStatus } from "./schema";

/** Not yet on chain, or never landed. Never shown on /proof or in the feed. */
export const PRE_OPEN_STATUSES = ["QUOTED", "PENDING", "PENDING_UNKNOWN", "FAILED_OPEN"] as const satisfies readonly BetStatus[];

/** A live position (badges, halted market and watchdog states included). */
export const LIVE_STATUSES = [
  "OPEN",
  "NEAR_TARGET",
  "NEAR_STOP",
  "TRIGGER_STUCK",
  "LIQ_RISK",
  "LONG_OPEN",
  "MARKET_HALTED",
] as const satisfies readonly BetStatus[];

/** Final states of a bet that was opened. Status updates out of these are refused unless forced. */
export const SETTLED_STATUSES = [
  "WON",
  "LOST_STOP",
  "LOST_LIQUIDATED",
  "CASHED_OUT",
  "CLOSED_EXTERNALLY",
  "CLOSED_BY_EXCHANGE",
  "ERROR_REVERSED",
] as const satisfies readonly BetStatus[];

/** Terminal = settled, plus FAILED_OPEN (nothing was placed). */
export const TERMINAL_STATUSES = [...SETTLED_STATUSES, "FAILED_OPEN"] as const satisfies readonly BetStatus[];

/** Bets that reached the chain: live or settled. These are the "real bets" of /proof. */
export const CONFIRMED_STATUSES = [...LIVE_STATUSES, ...SETTLED_STATUSES] as const satisfies readonly BetStatus[];

/** Need reconciliation by the cron / on read (§7.6): pending signatures and live positions. */
export const ACTIVE_STATUSES = ["PENDING", "PENDING_UNKNOWN", ...LIVE_STATUSES] as const satisfies readonly BetStatus[];

/** North-star settled states (§1.7): WON, LOST_STOP, CASHED_OUT. */
export const NORTH_STAR_STATUSES = ["WON", "LOST_STOP", "CASHED_OUT"] as const satisfies readonly BetStatus[];

const has = (list: readonly BetStatus[], s: BetStatus) => list.includes(s);
export const isTerminalStatus = (s: BetStatus) => has(TERMINAL_STATUSES, s);
export const isSettledStatus = (s: BetStatus) => has(SETTLED_STATUSES, s);
export const isLiveStatus = (s: BetStatus) => has(LIVE_STATUSES, s);
