"use client";

import { useCallback, useRef, useState } from "react";
import type { BetCloseResponse, BetSubmitResponse } from "@/lib/api-types";
import { api, ApiClientError } from "@/lib/api/client";
import { DemoError, demoBetView } from "@/lib/demo/model";
import { demoStore } from "@/lib/demo/store";
import { useDemoCashOut } from "@/lib/demo/use-demo";
import { pagesApi } from "@/lib/api/pages-api";
import { REAL_BETS, REAL_BETS_SOON } from "@/lib/session/real-bets";
import { walletApi } from "@/lib/wallet/api";
import { UnsafeTransactionError, verifyTransactionForWallet } from "@/lib/wallet/inspect";
import { submitModeFor } from "@/lib/wallet/standard";
import type { WalletConnector } from "@/lib/wallet/types";
import { DEMO_MARK_MAX_AGE_MS, demoCashOutError, demoCloseQuote, demoCloseResult, demoConfirmMark } from "./demo-cash-out";

const pause = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * The demo bet's live numbers for the review step: the settler's last mark, refreshed from
 * GET /api/markets when it is older than 10 s (and a touch it reveals settles the bet first).
 */
async function demoReview(betId: string) {
  const stored = demoStore.get()?.bets.find((b) => b.id === betId);
  if (!stored) throw new DemoError("NOT_FOUND", "This demo bet doesn't exist anymore.");
  let mark = demoStore.marks().get(stored.symbol);
  if (!mark || Date.now() - mark.at > DEMO_MARK_MAX_AGE_MS) {
    const r = await api.markets();
    const m = r.source === "api" ? r.data.markets.find((x) => x.symbol === stored.symbol) : undefined;
    if (m && m.mark > 0) {
      mark = { mark: m.mark, at: Date.now() };
      demoStore.setMark(stored.symbol, m.mark, mark.at);
    }
  }
  const now = demoStore.get()?.bets.find((b) => b.id === betId) ?? stored;
  return demoCloseQuote(demoBetView(now, mark?.mark, Date.now()));
}

/**
 * Cash out / collect (PLAN §5.2 F8, §7.3): POST /api/bets/:id/close builds the unsigned tx (cancel
 * both exits + reduce-only close + Memo) → the client checks it (§7.8 allow-list, fee payer, memo)
 * → the user's wallet signs (Phantom sends itself, D10) → POST /api/bets/:id/submit {kind:"close"}.
 * Nothing is signed without the user's explicit confirm.
 */
export type CashOutState =
  | { step: "idle" }
  | { step: "building"; betId: string }
  | { step: "review"; betId: string; close: BetCloseResponse }
  | { step: "signing"; betId: string; close: BetCloseResponse }
  | { step: "sending"; betId: string; close: BetCloseResponse }
  | { step: "done"; betId: string; close: BetCloseResponse; result: BetSubmitResponse }
  | { step: "error"; betId: string; message: string; close?: BetCloseResponse; retry: "build" | "none" };

export const closeMemo = (betId: string) => `before:v1:${betId}:close`;

/** True when the wallet says the user declined (code 4001 or the usual words). */
export function isUserRejection(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (e?.code === 4001) return true;
  return typeof e?.message === "string" && /reject|declin|denied|cancel/i.test(e.message);
}

export function cashOutErrorMessage(err: unknown, mode: "cashout" | "collect" = "cashout"): string {
  const what = mode === "collect" ? "collect" : "cash-out";
  if (isUserRejection(err)) return `No ${what} sent. Your bet is still live and nothing changed.`;
  if (err instanceof UnsafeTransactionError) return `${err.message} Nothing was signed.`;
  if (err instanceof ApiClientError) {
    if (err.code === "ATTESTATION_REQUIRED") return "Confirm the eligibility check first (connect again from the header), then try again.";
    if (err.code === "FORBIDDEN_REGION") return "Cash-out isn't available from your region.";
    return err.message;
  }
  return `Something went wrong before the ${what} was sent. Nothing was signed.`;
}

/**
 * `demo`: the demo session's cash-out (user fix #5). Same states and panel; the value is core
 * cashOut() at the live Phoenix mark, credited to the demo balance. No wallet, nothing sent.
 */
export function useCashOut(wallet: { address: string | null; connector: WalletConnector | null }, onSettled?: () => void, demo = false) {
  const [state, setState] = useState<CashOutState>({ step: "idle" });
  const busy = useRef(false);
  const demoCashOut = useDemoCashOut();
  /** When the demo review on screen was made (its amount is honoured for DEMO_QUOTE_HOLD_MS). */
  const reviewedAt = useRef(0);

  const start = useCallback(
    async (betId: string) => {
      if (busy.current) return;
      if (demo) {
        busy.current = true;
        setState({ step: "building", betId });
        try {
          const close = await demoReview(betId);
          reviewedAt.current = Date.now();
          setState({ step: "review", betId, close });
        } catch (err) {
          setState({ step: "error", betId, ...demoCashOutError(err) });
        } finally {
          busy.current = false;
        }
        return;
      }
      if (!wallet.address) return;
      // Real bets off (lib/session/real-bets.ts): no real transaction is built or signed from the UI.
      if (!REAL_BETS) return void setState({ step: "error", betId, message: REAL_BETS_SOON, retry: "none" });
      busy.current = true;
      setState({ step: "building", betId });
      try {
        const close = await pagesApi.closeBet(betId, wallet.address);
        setState({ step: "review", betId, close });
      } catch (err) {
        setState({ step: "error", betId, message: cashOutErrorMessage(err), retry: "build" });
      } finally {
        busy.current = false;
      }
    },
    [wallet.address, demo],
  );

  const confirm = useCallback(async () => {
    if (demo) {
      if (busy.current || state.step !== "review") return;
      busy.current = true;
      const { betId, close } = state;
      setState({ step: "sending", betId, close });
      try {
        await pause(350);
        const at = demoConfirmMark(close, reviewedAt.current, Date.now());
        if (at === null) {
          // The amount on screen is too old to honour: show the current one and let them confirm that.
          const fresh = await demoReview(betId);
          reviewedAt.current = Date.now();
          setState({ step: "review", betId, close: fresh });
          return;
        }
        const value = await demoCashOut(betId, at);
        const after = demoStore.get()?.bets.find((b) => b.id === betId);
        if (!after) throw new Error("missing");
        setState({ step: "done", betId, close, result: demoCloseResult(demoBetView(after, undefined, Date.now()), value) });
        onSettled?.();
      } catch (err) {
        setState({ step: "error", betId, close, ...demoCashOutError(err) });
      } finally {
        busy.current = false;
      }
      return;
    }
    if (busy.current || state.step !== "review" || !wallet.address || !wallet.connector) return;
    busy.current = true;
    const { betId, close } = state;
    const connector = wallet.connector;
    let signed = false;
    try {
      verifyTransactionForWallet(close.txBase64, wallet.address, { memo: closeMemo(betId) });
      setState({ step: "signing", betId, close });
      let result: BetSubmitResponse;
      if (submitModeFor(connector) === "signature" && connector.signAndSendTransaction) {
        const signature = await connector.signAndSendTransaction(close.txBase64);
        signed = true;
        setState({ step: "sending", betId, close });
        result = await walletApi.submitBet(betId, { signature, kind: "close" });
      } else {
        const signedTx = await connector.signTransaction(close.txBase64);
        signed = true;
        setState({ step: "sending", betId, close });
        result = await walletApi.submitBet(betId, { signedTx, kind: "close" });
      }
      if (result.outcome === "failed" || result.outcome === "expired") {
        setState({ step: "error", betId, close, message: result.message || "The cash-out didn't go through. Your bet is still live.", retry: "build" });
      } else {
        setState({ step: "done", betId, close, result });
      }
      onSettled?.();
    } catch (err) {
      const message = signed
        ? "Your wallet signed, but we couldn't confirm the cash-out yet. It may still land: this list updates every few seconds. Don't sign again until it does."
        : cashOutErrorMessage(err, close.mode);
      setState({ step: "error", betId, close, message, retry: signed ? "none" : "build" });
      if (signed) onSettled?.();
    } finally {
      busy.current = false;
    }
  }, [state, wallet.address, wallet.connector, onSettled, demo, demoCashOut]);

  const reset = useCallback(() => {
    if (!busy.current) setState({ step: "idle" });
  }, []);

  return { state, start, confirm, reset };
}

/**
 * Development only: the "review" step for an example (mock) bet, so the 09 popover / M8 sheet can be
 * checked without a wallet (`/bets?mock=1&cashout=<id>`). Numbers are the example bet's own; nothing
 * can be signed (the transaction is empty and Confirm is a no-op in preview).
 */
export function previewCashOutState(bet: {
  id: string;
  cashOutValue?: number;
  holdValue?: number;
  liveChance?: number;
  mark?: number;
  canCollect?: boolean;
}): CashOutState {
  return {
    step: "review",
    betId: bet.id,
    close: {
      betId: bet.id,
      tx: "",
      txBase64: "",
      mode: bet.canCollect ? "collect" : "cashout",
      cashOutValue: bet.cashOutValue ?? 0,
      holdValue: bet.holdValue ?? null,
      liveChance: bet.liveChance ?? 0,
      mark: bet.mark ?? 0,
      lines: [],
      submit: { path: "", modes: [] },
      txInfo: { bytes: 0, programs: [], memo: "", lastValidBlockHeight: 0, simulatedUnits: null },
    },
  };
}
