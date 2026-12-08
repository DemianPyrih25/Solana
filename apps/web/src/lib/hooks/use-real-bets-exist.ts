"use client";

import { useSyncExternalStore } from "react";

/** GET /api/proof/exists. */
export interface ProofExistsResponse {
  readonly realBets: boolean;
}

/** Last answer, so a returning visitor's chrome doesn't pop the links in after the fetch. */
export const REAL_BETS_EXIST_KEY = "before.realBetsExist";
const REFRESH_MS = 120_000;

let value: boolean | null = null;
let timer: number | null = null;
let inflight = false;
const listeners = new Set<() => void>();

function stored(): boolean {
  try {
    return window.localStorage.getItem(REAL_BETS_EXIST_KEY) === "1";
  } catch {
    return false;
  }
}

function set(next: boolean) {
  if (next === value) return;
  value = next;
  try {
    if (next) window.localStorage.setItem(REAL_BETS_EXIST_KEY, "1");
    else window.localStorage.removeItem(REAL_BETS_EXIST_KEY);
  } catch {
    /* private mode: memory only */
  }
  for (const l of listeners) l();
}

async function refresh() {
  if (inflight) return;
  inflight = true;
  try {
    const res = await fetch("/api/proof/exists", { headers: { accept: "application/json" } });
    if (res.ok) set(((await res.json()) as Partial<ProofExistsResponse>).realBets === true);
  } catch {
    /* offline: keep the last answer */
  } finally {
    inflight = false;
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (listeners.size === 1) {
    void refresh();
    timer = window.setInterval(() => void refresh(), REFRESH_MS);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };
}

function snapshot(): boolean {
  if (value === null) value = stored();
  return value;
}

/**
 * True once a real bet is on mainnet (user fix #7; canary bets count, demo never does). Until then
 * the chrome hides Proof and Leaderboard: the header nav, phone menu and tab bar, the footer, the
 * 404 links. One shared poll (every 2 min) for every caller; false during SSR and hydration, then
 * the last known answer from this device, then the server's. The routes stay reachable by URL.
 */
export function useRealBetsExist(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
