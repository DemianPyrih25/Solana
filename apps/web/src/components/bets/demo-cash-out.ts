/**
 * Demo cash-out (user fix #5) in the shapes the real cash-out panel already renders: the "review"
 * numbers come from the demo bet's live valuation (core cashOut() at the live Phoenix mark), and
 * the "done" result is the demo store's credit. Nothing here signs, sends or calls /api/bets.
 */
import type { BetCloseResponse, BetSubmitResponse, MyBetView } from "@/lib/api-types";
import { DemoError } from "@/lib/demo/model";

/** A live mark older than this is refreshed (GET /api/markets) before the review shows a value. */
export const DEMO_MARK_MAX_AGE_MS = 10_000;

/**
 * How long the amount a demo review shows is honoured: confirming within this pays exactly that
 * amount (valued at the review's mark); later, the review is refreshed and shown again first, so the
 * number paid is always the number on screen.
 */
export const DEMO_QUOTE_HOLD_MS = 10_000;

/** The mark a demo confirm settles at: the review's own while it is held, else null (refresh first). */
export function demoConfirmMark(close: Pick<BetCloseResponse, "mark">, reviewedAt: number, now: number): number | null {
  if (!(close.mark > 0) || !(reviewedAt > 0)) return null;
  return now - reviewedAt <= DEMO_QUOTE_HOLD_MS ? close.mark : null;
}

/** The panel's "review" payload for an open demo bet with live numbers; throws when it can't be cashed out. */
export function demoCloseQuote(view: MyBetView): BetCloseResponse {
  if (view.settled) throw new DemoError("NOT_OPEN", "This bet has already settled.");
  if (view.cashOutValue == null || view.mark == null || view.liveChance == null) {
    throw new DemoError("NO_PRICE", "Live prices are unavailable right now. Try again shortly.");
  }
  return {
    betId: view.id,
    tx: "",
    txBase64: "",
    mode: "cashout",
    cashOutValue: view.cashOutValue,
    holdValue: view.holdValue ?? null,
    liveChance: view.liveChance,
    mark: view.mark,
    lines: [],
    submit: { path: "", modes: [] },
    txInfo: { bytes: 0, programs: [], memo: "demo", lastValidBlockHeight: 0, simulatedUnits: null },
  };
}

/** The panel's "done" payload once the demo store credited `value`. `after` is the bet as stored now. */
export function demoCloseResult(after: MyBetView, value: number): BetSubmitResponse {
  return {
    betId: after.id,
    kind: "close",
    status: after.status,
    signature: null,
    outcome: "confirmed",
    solscanUrl: null,
    message: "Demo cash-out: no real money moved and nothing was sent on-chain.",
    bet: { ...after, returned: after.returned ?? value },
  };
}

/** User-facing message + whether "Try again" makes sense, for any error the demo cash-out throws. */
export function demoCashOutError(err: unknown): { message: string; retry: "build" | "none" } {
  if (err instanceof DemoError) {
    if (err.code === "NOT_OPEN") return { message: "This bet settled before the cash-out. Its result is in My bets.", retry: "none" };
    if (err.code === "NOT_FOUND") return { message: err.message, retry: "none" };
    return { message: err.message, retry: "build" };
  }
  return { message: "Live prices are unavailable right now. Try again shortly.", retry: "build" };
}
