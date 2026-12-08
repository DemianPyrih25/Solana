/**
 * Session mode persistence and the `?demo=1` switch (user fixes #5, #6). Pure helpers + a tiny
 * external store over localStorage, so the session kind survives reloads and follows other tabs.
 * The wallet itself is remembered by WalletProvider ("before.wallet"); this only stores whether
 * demo mode is on.
 */
import type { StorageLike } from "../demo/store";

export const SESSION_STORAGE_KEY = "before.session";
export const DEMO_PARAM = "demo";

export type SessionKind = "none" | "wallet" | "demo";

/** `?demo=1` (also "true", "yes", "on") turns demo mode on. `?demo=0` is ignored. */
export function demoParamOn(search: string | URLSearchParams): boolean {
  const params = typeof search === "string" ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search) : search;
  const v = params.get(DEMO_PARAM);
  if (v === null) return false;
  return ["", "1", "true", "yes", "on"].includes(v.trim().toLowerCase());
}

/**
 * The same URL without the `demo` param (path + remaining query + hash), or null when there is
 * nothing to strip. Used with history.replaceState so the switch leaves no trace in the address bar.
 */
export function stripDemoParam(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href, "http://local");
  } catch {
    return null;
  }
  if (!url.searchParams.has(DEMO_PARAM)) return null;
  url.searchParams.delete(DEMO_PARAM);
  const q = url.searchParams.toString();
  return `${url.pathname}${q ? `?${q}` : ""}${url.hash}`;
}

/** The one session kind: demo and wallet are exclusive; a user-connected wallet ends demo (see SessionProvider). */
export function resolveKind(i: { walletConnected: boolean; demoOn: boolean }): SessionKind {
  if (i.demoOn) return "demo";
  return i.walletConnected ? "wallet" : "none";
}

export interface ModeStore {
  demoOn(): boolean;
  setDemoOn(on: boolean): void;
  subscribe(listener: () => void): () => void;
}

export function createModeStore(storage: () => StorageLike | null): ModeStore {
  const listeners = new Set<() => void>();
  // Memory fallback so demo still works for this page view when storage is unavailable.
  let memory: boolean | null = null;
  return {
    demoOn() {
      try {
        const s = storage();
        if (s) return s.getItem(SESSION_STORAGE_KEY) === "demo";
      } catch {
        /* fall through */
      }
      return memory === true;
    },
    setDemoOn(on) {
      memory = on;
      try {
        const s = storage();
        if (on) s?.setItem(SESSION_STORAGE_KEY, "demo");
        else s?.removeItem(SESSION_STORAGE_KEY);
      } catch {
        /* memory only */
      }
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      const onStorage = (e: StorageEvent) => {
        if (e.key === SESSION_STORAGE_KEY || e.key === null) listener();
      };
      if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
  };
}

export const modeStore: ModeStore = createModeStore(() => (typeof window === "undefined" ? null : window.localStorage));
