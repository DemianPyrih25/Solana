/**
 * Bet records and the §4.9 settlement state set. Field names mirror packages/db `bets`,
 * `bet_events`, `users`, `trader_accounts` (PLAN §7.5 plus migration 0001: tick_usd, is_demo,
 * created_at), so the Postgres repository and the in-memory store share one shape.
 */
import type { BetDirection } from "@/lib/api-types";

export const BET_STATUSES = [
  "QUOTED",
  "PENDING",
  "PENDING_UNKNOWN",
  "FAILED_OPEN",
  "OPEN",
  "NEAR_TARGET",
  "NEAR_STOP",
  "TRIGGER_STUCK",
  "LIQ_RISK",
  "LONG_OPEN",
  "WON",
  "LOST_STOP",
  "LOST_LIQUIDATED",
  "CASHED_OUT",
  "CLOSED_EXTERNALLY",
  "CLOSED_BY_EXCHANGE",
  "MARKET_HALTED",
  "ERROR_REVERSED",
] as const;
export type BetStatus = (typeof BET_STATUSES)[number];

/** Not yet known to be on chain. */
export const PRE_OPEN: ReadonlySet<BetStatus> = new Set(["QUOTED", "PENDING", "PENDING_UNKNOWN"]);
/** A live position (OPEN and its watchdog variants). */
export const LIVE: ReadonlySet<BetStatus> = new Set(["OPEN", "NEAR_TARGET", "NEAR_STOP", "TRIGGER_STUCK", "LIQ_RISK", "LONG_OPEN", "MARKET_HALTED"]);
/** Final: nothing changes after these. */
export const TERMINAL: ReadonlySet<BetStatus> = new Set([
  "FAILED_OPEN",
  "WON",
  "LOST_STOP",
  "LOST_LIQUIDATED",
  "CASHED_OUT",
  "CLOSED_EXTERNALLY",
  "CLOSED_BY_EXCHANGE",
  "ERROR_REVERSED",
]);
/** Settled with a result (north star counts WON, LOST_STOP, CASHED_OUT). */
export const SETTLED_RESULT: ReadonlySet<BetStatus> = new Set(["WON", "LOST_STOP", "CASHED_OUT"]);

export const isTerminal = (s: BetStatus) => TERMINAL.has(s);
export const isLive = (s: BetStatus) => LIVE.has(s);
export const isPreOpen = (s: BetStatus) => PRE_OPEN.has(s);

/** Allowed transitions (§4.9). Terminal states never move; reconciliation is idempotent. */
export function canTransition(from: BetStatus, to: BetStatus): boolean {
  if (from === to) return true;
  if (isTerminal(from)) return false;
  if (to === "QUOTED") return false;
  if (isPreOpen(from)) return true;
  // Live bets move between watchdog states or settle; they never go back to pending.
  return !isPreOpen(to);
}

export interface BetRecord {
  id: string;
  code: string;
  wallet: string;
  symbol: string;
  direction: BetDirection;
  upperTicks: number;
  lowerTicks: number;
  /** USD per tick at bet time (db `tick_usd`). */
  tickUsd: number;
  /** Stake C in native USDC (1e6 per $1) = transferAmount = max trading loss (D1). */
  stakeNative: bigint;
  lots: number;
  entryPrice: number | null;
  notional: number | null;
  pEntry: number | null;
  quoteId: string | null;
  openSig: string | null;
  submitMode: "server" | "wallet" | null;
  subaccountIndex: number | null;
  phoenixPositionId: string | null;
  status: BetStatus;
  closeReason: string | null;
  closeSig: string | null;
  returnedNative: bigint | null;
  netPnl: number | null;
  fees: number | null;
  funding: number | null;
  builderFeeEst: number | null;
  setupRentLamports: bigint | null;
  isCanary: boolean;
  isDemo: boolean;
  createdAt: Date;
  openedAt: Date | null;
  settledAt: Date | null;
}

/** Ticket numbers at bet time, stored with the quote (db `quotes`, `params` jsonb). */
export interface BetQuoteRecord {
  id: string;
  wallet: string | null;
  symbol: string;
  direction: BetDirection;
  upperTicks: number;
  lowerTicks: number;
  stakeNative: bigint;
  mark: number;
  p: number;
  lots: number;
  notional: number;
  rWin: number;
  rWinMin: number;
  rLose: number;
  cost: number;
  liqEst: number;
  liqStress: number;
  slExecTicks: number;
  /** Full /api/quote payload plus build details (fee per side, σ, φ, lot, tx facts). */
  params: Record<string, unknown>;
  canary: boolean;
  expiresAt: Date;
  createdAt: Date;
}

export interface BetEventRecord {
  id: number;
  betId: string;
  type: string;
  payload: Record<string, unknown> | null;
  sig: string | null;
  at: Date;
}

export interface AttestationRecord {
  wallet: string;
  attestedAt: Date;
  attestVersion: string;
  attestSig: string;
  ipCountry: string | null;
  /** Exact signed message (stored so the attestation can be re-verified). */
  message: string;
}

export interface TraderAccountRecord {
  wallet: string;
  registeredVia: "flight" | "api" | "preexisting";
  onboardSig: string | null;
  rentPaidLamports: bigint | null;
  at: Date;
}

export interface AnalyticsEventRecord {
  wallet: string | null;
  session: string | null;
  name: string;
  props: Record<string, unknown> | null;
  at: Date;
}

export interface OpsIncidentRecord {
  kind: string;
  betId: string | null;
  detail: Record<string, unknown> | null;
  at: Date;
}

export const usdFromNative = (n: bigint | null): number | null => (n === null ? null : Number(n) / 1e6);
export const nativeFromUsd = (usd: number): bigint => BigInt(Math.round(usd * 1e6));
export const priceOf = (ticks: number, tickUsd: number): number => {
  const p = ticks * tickUsd;
  const dp = Math.max(0, -Math.floor(Math.log10(tickUsd)) + 1);
  return Number(p.toFixed(Math.min(12, dp)));
};
export const coreDirection = (d: BetDirection): "up" | "down" => (d === "up_first" ? "up" : "down");
