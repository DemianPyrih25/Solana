"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { LAST_MARKS_KEY } from "@/lib/hooks/use-markets";

function subscribeOnline(cb: () => void): () => void {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** `navigator.onLine`, live (online / offline events). The server and first paint assume online. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

/** A retry that is waiting to fire: 13 "Error · Phoenix slow" (x2DPv) shows it as "retrying in 3s · Attempt 2 of 5". */
export interface RetryWait {
  /** The attempt the next retry will be (the first request is attempt 1). */
  readonly attempt: number;
  readonly of: number;
  /** How long this wait is; the panel counts it down. */
  readonly delayMs: number;
  /** Changes whenever the wait (re)starts — a new attempt or a fresh failed response — so a countdown can restart with it. */
  readonly key: string;
  /** Retry straight away. */
  readonly retryNow: () => void;
}

/**
 * Quiet first-load retries with back-off (0.8 s, 1.6 s, 3.2 s, …). `failed` only turns true once every
 * retry has failed too, so a single rate-limited upstream response shows the loading state instead of
 * a broken screen; `waiting` describes the pending retry for the "Phoenix is slow" panel.
 */
export function useRetry(r: { data: unknown; error: Error | undefined; reload: () => void }, key: string, retries = 3): { failed: boolean; waiting: RetryWait | null } {
  const [tries, setTries] = useState({ key, n: 0 });
  if (tries.key !== key || (r.data !== undefined && tries.n !== 0)) setTries({ key, n: 0 });
  const failing = !!r.error && r.data === undefined;
  const n = tries.key === key ? tries.n : 0;
  // The timer below restarts on every new error object (a slow retry that fails again); count those
  // so the visible countdown restarts with it instead of hitting 0 early and showing a full bar.
  const [errs, setErrs] = useState<{ err: Error | undefined; id: number }>({ err: r.error, id: 0 });
  if (errs.err !== r.error) setErrs({ err: r.error, id: errs.id + 1 });
  const { reload } = r;
  const delayMs = 800 * 2 ** n;
  useEffect(() => {
    if (!failing || n >= retries) return;
    const id = window.setTimeout(() => {
      setTries({ key, n: n + 1 });
      reload();
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [failing, n, retries, reload, key, r.error, delayMs]);
  const retryNow = useCallback(() => {
    setTries({ key, n: n + 1 });
    reload();
  }, [key, n, reload]);
  const failed = failing && n >= retries;
  return { failed, waiting: failing && !failed ? { attempt: n + 2, of: retries + 1, delayMs, key: `${key}:${n}:${errs.id}`, retryNow } : null };
}

/** Milliseconds left of a `ms` countdown that restarts whenever `key` changes; ticks every 250 ms. */
export function useCountdown(ms: number, key: string | number): number {
  const [state, setState] = useState({ key, left: ms });
  if (state.key !== key) setState({ key, left: ms });
  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => {
      const left = Math.max(0, ms - (Date.now() - start));
      setState({ key, left });
      if (left === 0) window.clearInterval(id);
    }, 250);
    return () => window.clearInterval(id);
  }, [ms, key]);
  return state.key === key ? state.left : ms;
}

const noop = () => () => {};

/**
 * The last live mark this browser saw for `symbol` (written by `useMarkets`), at most a day old, or
 * null. The market loading page uses it only to fill the ticket's default prices (the same
 * `headlineLevels` the live ticket opens with); chance and payout stay skeletons until Phoenix answers.
 */
export function useLastMark(symbol: string): number | null {
  return useSyncExternalStore(noop, () => readLastMark(symbol), () => null);
}

/** A primitive (number or null), so `useSyncExternalStore` sees a stable snapshot. */
function readLastMark(symbol: string): number | null {
  if (!symbol) return null;
  try {
    const raw = window.localStorage.getItem(LAST_MARKS_KEY);
    if (!raw) return null;
    const hit = (JSON.parse(raw) as Record<string, { mark?: unknown; at?: unknown } | undefined>)[symbol];
    const mark = typeof hit?.mark === "number" ? hit.mark : NaN;
    const at = typeof hit?.at === "number" ? hit.at : 0;
    return mark > 0 && Date.now() - at < 86_400_000 ? mark : null;
  } catch {
    return null;
  }
}
