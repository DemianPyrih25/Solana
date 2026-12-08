import type { Candle } from "@/lib/api/types";

/**
 * Older price history for the bet-screen chart (PriceChart): when the user pans to the left edge,
 * the chart asks for the page of candles before its first bar and prepends it. Pages are kept per
 * market and timeframe for the session, so switching 1D → 1W → 1D keeps what was already loaded.
 */

/** Older bars are fetched once the left edge of the view is this close to the first loaded bar. */
export const PREFETCH_BARS = 20;
/** Stop paging after this many older bars per market and timeframe (memory, and the axis stays usable). */
export const MAX_OLDER_BARS = 6000;
/** After a failed page, wait this long before trying again. */
export const RETRY_MS = 5_000;

/** Ascending by time, one candle per time; on a clash the `newer` list wins (it is the fresher read). */
export function mergeCandles(older: readonly Candle[], newer: readonly Candle[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const c of older) if (Number.isFinite(c.time)) byTime.set(c.time, c);
  for (const c of newer) if (Number.isFinite(c.time)) byTime.set(c.time, c);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** Is the left edge of the visible logical range within `bars` of the first loaded bar (index 0)? */
export function nearLeftEdge(range: { readonly from: number } | null, bars: number = PREFETCH_BARS): boolean {
  return range !== null && Number.isFinite(range.from) && range.from <= bars;
}

/** Loads the page of candles opening strictly before `before` (unix s), oldest first. */
export type LoadOlder = (before: number) => Promise<readonly Candle[]>;

interface Entry {
  older: Candle[];
  /** The history ran out (an empty page) or hit MAX_OLDER_BARS. */
  done: boolean;
  pending: Promise<number> | null;
  failedAt: number;
}

export interface HistoryStore {
  /** The older candles loaded so far for `key` (`SOL:1h`), ascending. */
  older(key: string): readonly Candle[];
  /** Nothing more to load for `key`. */
  done(key: string): boolean;
  /** A page is on its way for `key`. */
  loading(key: string): boolean;
  /**
   * Fetches the page before `before` unless one is already on its way, the history ran out or the
   * last try failed under RETRY_MS ago. Resolves to the number of new older candles (0: nothing new).
   * Never rejects.
   */
  loadOlder(key: string, before: number, load: LoadOlder): Promise<number>;
}

export function createHistoryStore(now: () => number = Date.now): HistoryStore {
  const entries = new Map<string, Entry>();
  const entry = (key: string): Entry => {
    let e = entries.get(key);
    if (!e) {
      e = { older: [], done: false, pending: null, failedAt: -Infinity };
      entries.set(key, e);
    }
    return e;
  };
  return {
    older: (key) => entries.get(key)?.older ?? [],
    done: (key) => entries.get(key)?.done ?? false,
    loading: (key) => entries.get(key)?.pending != null,
    loadOlder(key, before, load) {
      const e = entry(key);
      if (e.pending) return e.pending;
      if (e.done || !Number.isFinite(before) || now() - e.failedAt < RETRY_MS) return Promise.resolve(0);
      const p = load(before).then(
        (rows) => {
          const fresh = rows.filter((c) => Number.isFinite(c.time) && c.time < before);
          if (fresh.length === 0) {
            e.done = true;
            return 0;
          }
          const n = e.older.length;
          e.older = mergeCandles(fresh, e.older);
          if (e.older.length >= MAX_OLDER_BARS) e.done = true;
          return e.older.length - n;
        },
        () => {
          e.failedAt = now();
          return 0;
        },
      );
      e.pending = p.finally(() => {
        e.pending = null;
      });
      return e.pending;
    },
  };
}
