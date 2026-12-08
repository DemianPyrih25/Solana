/**
 * Demo persistence: one localStorage key, read through an external store (useSyncExternalStore).
 * Local only: nothing here is ever sent to a server route, a wallet or the chain. Other tabs follow
 * along through the `storage` event. Last live marks are kept in memory (not persisted) for
 * cash-out and views.
 */
import { newDemoState, parseDemoState, type DemoState } from "./model";

export const DEMO_STORAGE_KEY = "before.demo.v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DemoStore {
  /** Current state, or null when no demo was ever started on this device. */
  get(): DemoState | null;
  /** Creates the $100 state on first use and returns it. */
  ensure(now: number): DemoState;
  /** Applies an update to the current state (no-op without one). Returns the new state. */
  update(fn: (s: DemoState) => DemoState): DemoState | null;
  /** Wipes demo bets and balance back to a fresh $100. */
  reset(now: number): DemoState;
  /** Removes all demo data from this device. */
  clear(): void;
  subscribe(listener: () => void): () => void;
  /** Last live marks seen by the settler (symbol → {mark, at}). Memory only. */
  marks(): ReadonlyMap<string, { readonly mark: number; readonly at: number }>;
  setMark(symbol: string, mark: number, at: number): void;
}

export function createDemoStore(storage: () => StorageLike | null): DemoStore {
  let cache: { raw: string | null; state: DemoState | null } | null = null;
  const listeners = new Set<() => void>();
  let marks = new Map<string, { mark: number; at: number }>();

  const read = (): DemoState | null => {
    let raw: string | null = null;
    try {
      raw = storage()?.getItem(DEMO_STORAGE_KEY) ?? null;
    } catch {
      raw = null;
    }
    if (cache && cache.raw === raw) return cache.state;
    let state: DemoState | null = null;
    try {
      state = raw ? parseDemoState(JSON.parse(raw)) : null;
    } catch {
      state = null;
    }
    cache = { raw, state };
    return state;
  };

  const emit = () => {
    for (const l of listeners) l();
  };

  const write = (state: DemoState | null) => {
    const raw = state ? JSON.stringify(state) : null;
    try {
      const s = storage();
      if (raw === null) s?.removeItem(DEMO_STORAGE_KEY);
      else s?.setItem(DEMO_STORAGE_KEY, raw);
    } catch {
      /* private mode / full: the demo still works for this page view */
    }
    cache = { raw, state };
    emit();
  };

  return {
    get: read,
    ensure(now) {
      const s = read();
      if (s) return s;
      const fresh = newDemoState(now);
      write(fresh);
      return fresh;
    },
    update(fn) {
      const s = read();
      if (!s) return null;
      const next = fn(s);
      if (next !== s) write(next);
      return next;
    },
    reset(now) {
      const fresh = newDemoState(now);
      write(fresh);
      return fresh;
    },
    clear() {
      write(null);
    },
    subscribe(listener) {
      listeners.add(listener);
      const onStorage = (e: StorageEvent) => {
        if (e.key === DEMO_STORAGE_KEY || e.key === null) {
          cache = null;
          listener();
        }
      };
      if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
    marks: () => marks,
    setMark(symbol, mark, at) {
      if (!(mark > 0)) return;
      const prev = marks.get(symbol);
      if (prev && prev.mark === mark && at - prev.at < 1000) return;
      marks = new Map(marks).set(symbol, { mark, at });
      emit();
    },
  };
}

/** The browser's demo store (localStorage). */
export const demoStore: DemoStore = createDemoStore(() => (typeof window === "undefined" ? null : window.localStorage));
