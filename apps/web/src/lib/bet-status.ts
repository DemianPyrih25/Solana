import type { BetStatus } from "./api/types";

export type StatusTone = "neutral" | "up" | "down" | "warn";

/** User-facing words for §4.9 states (vocabulary §5.3: no "liquidated" / "PnL" on main screens). */
export const STATUS_COPY: Record<BetStatus, { label: string; tone: StatusTone; settled: boolean }> = {
  QUOTED: { label: "Quoted", tone: "neutral", settled: false },
  PENDING: { label: "Placing…", tone: "neutral", settled: false },
  PENDING_UNKNOWN: { label: "Checking your bet…", tone: "warn", settled: false },
  FAILED_OPEN: { label: "Not placed", tone: "neutral", settled: true },
  OPEN: { label: "Live", tone: "neutral", settled: false },
  NEAR_TARGET: { label: "Near target", tone: "up", settled: false },
  NEAR_STOP: { label: "Near floor", tone: "down", settled: false },
  TRIGGER_STUCK: { label: "Target reached, tap to collect", tone: "up", settled: false },
  LIQ_RISK: { label: "Cash out recommended", tone: "warn", settled: false },
  LONG_OPEN: { label: "Still open", tone: "neutral", settled: false },
  WON: { label: "Won", tone: "up", settled: true },
  LOST_STOP: { label: "Stopped", tone: "down", settled: true },
  // A floor gapped through is still "Stopped" for the person (the status line says it gapped).
  LOST_LIQUIDATED: { label: "Stopped", tone: "down", settled: true },
  CASHED_OUT: { label: "Cashed out", tone: "neutral", settled: true },
  CLOSED_EXTERNALLY: { label: "Closed outside Before", tone: "neutral", settled: true },
  CLOSED_BY_EXCHANGE: { label: "Closed by exchange", tone: "neutral", settled: true },
  MARKET_HALTED: { label: "Market paused", tone: "warn", settled: false },
  ERROR_REVERSED: { label: "Reversed", tone: "warn", settled: true },
};

export const isSettled = (s: BetStatus) => STATUS_COPY[s].settled;

/** Solana explorer link for a transaction signature (PLAN: every bet links to Solscan). */
export const solscanTx = (sig: string) => `https://solscan.io/tx/${encodeURIComponent(sig)}`;
