"use client";

import { useEffect, useState } from "react";
import type { BalanceResponse } from "../api-types";
import { walletApi } from "./api";

const REFRESH_EVENT = "before:balance-refresh";

/** Ask every balance display to refetch (after a bet, a cash-out or onboarding). */
export function refreshBalance(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(REFRESH_EVENT));
}

export interface BalanceState {
  readonly data: BalanceResponse | null;
  readonly loading: boolean;
  readonly error: boolean;
}

/**
 * Before balance (Phoenix cross account, PLAN §5.2 F9) for the connected wallet, from
 * GET /api/me/balance. Refreshes every 30 s while visible and on {@link refreshBalance}.
 */
export function useBalance(wallet: string | null, refreshMs = 30_000): BalanceState {
  const [state, setState] = useState<BalanceState & { wallet: string | null }>({ data: null, loading: wallet !== null, error: false, wallet });
  const [tick, setTick] = useState(0);

  if (state.wallet !== wallet) setState({ data: null, loading: wallet !== null, error: false, wallet });

  useEffect(() => {
    if (!wallet) return;
    const ctrl = new AbortController();
    walletApi.balance(wallet, ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) setState({ data, loading: false, error: false, wallet });
      },
      () => {
        if (!ctrl.signal.aborted) setState((s) => ({ ...s, loading: false, error: true }));
      },
    );
    return () => ctrl.abort();
  }, [wallet, tick]);

  useEffect(() => {
    if (!wallet) return;
    const bump = () => setTick((t) => t + 1);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") bump();
    }, refreshMs);
    window.addEventListener(REFRESH_EVENT, bump);
    return () => {
      window.clearInterval(id);
      window.removeEventListener(REFRESH_EVENT, bump);
    };
  }, [wallet, refreshMs]);

  return { data: state.data, loading: state.loading, error: state.error };
}
