"use client";

/**
 * One shared, deduplicated $10 quote cache for the Markets screen (04 / M3).
 *
 * The screen shows the same level pair in several places (featured stats, table row, aside rung,
 * starter strip, mobile card), and the desktop and mobile layouts are both mounted. With one
 * `useQuote` per cell that was ~20 POST /api/quote every 5 s from one tab, over the per-IP
 * QUOTE_RATE_LIMIT (120/min). Here every distinct request is fetched once, by at most
 * MAX_IN_FLIGHT at a time, refreshed every REFRESH_MS (the quote TTL) while something shows it and
 * the tab is visible, and kept for KEEP_MS after the last viewer leaves (filters/sorts don't flash
 * "…"). A 429 pauses the whole queue for a while instead of hammering the limiter.
 */
import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";
import type { Quote, QuoteRequest } from "@/lib/api/types";
import { quoteKey } from "./market-utils";

export const REFRESH_MS = 15_000;
const RETRY_MS = 4_000;
const KEEP_MS = 60_000;
const MAX_IN_FLIGHT = 4;
const BACKOFF_MS = 12_000;
/**
 * Chance-drift refresh (coin-flip cards): when the chance a card shows at the live mark has moved
 * this far from the chance its quote was made at, the quote is asked again early (but not more
 * often than NUDGE_MIN_AGE_MS), so the If right / If wrong amounts never trail the chance by a
 * whole refresh.
 */
export const NUDGE_DRIFT = 0.003;
export const NUDGE_MIN_AGE_MS = 4_000;
/** A server-rendered quote is only shown while it is this fresh; after that the screen asks again. */
const SEED_FRESH_MS = 30_000;

/**
 * Quotes the server worked out while rendering the page (same engine as POST /api/quote, so the
 * first paint already has real payouts instead of "…"), keyed by `quoteKey`, with when they were made.
 */
export interface QuoteSeed {
  readonly at: number;
  readonly quotes: Readonly<Record<string, Quote>>;
}
const NO_SEED: QuoteSeed = { at: 0, quotes: {} };
export const QuoteSeedContext = createContext<QuoteSeed>(NO_SEED);

interface Entry {
  readonly req: QuoteRequest;
  data: Quote | undefined;
  /** When `data` was fetched (ms epoch). */
  fetchedAt: number;
  /** When the next fetch is due (ms epoch); 0 = as soon as possible. */
  due: number;
  inFlight: boolean;
  queued: boolean;
  readonly subs: Set<() => void>;
  drop: ReturnType<typeof setTimeout> | null;
}

const entries = new Map<string, Entry>();
const queue: string[] = [];
let running = 0;
let pausedUntil = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
let wake: ReturnType<typeof setTimeout> | null = null;

const isVisible = () => typeof document === "undefined" || document.visibilityState === "visible";

function pump() {
  const now = Date.now();
  if (now < pausedUntil) {
    if (!wake) wake = setTimeout(() => ((wake = null), pump()), pausedUntil - now);
    return;
  }
  while (running < MAX_IN_FLIGHT && queue.length > 0) {
    const key = queue.shift() as string;
    const e = entries.get(key);
    if (!e) continue;
    e.queued = false;
    if (e.inFlight || e.subs.size === 0) continue;
    e.inFlight = true;
    running += 1;
    api.quote(e.req).then(
      (r) => {
        e.data = r.data;
        e.fetchedAt = Date.now();
        e.due = Date.now() + REFRESH_MS;
      },
      (err: unknown) => {
        const status = (err as { status?: number } | null)?.status;
        if (status === 429) pausedUntil = Date.now() + BACKOFF_MS;
        // Keep the last good numbers on screen; try again soon (or at the normal pace for 4xx).
        e.due = Date.now() + (status === 429 || status === undefined || status >= 500 ? RETRY_MS : REFRESH_MS);
      },
    ).finally(() => {
      e.inFlight = false;
      running -= 1;
      e.subs.forEach((f) => f());
      pump();
    });
  }
}

function enqueueDue() {
  if (!isVisible()) return;
  const now = Date.now();
  for (const [key, e] of entries) {
    if (e.subs.size > 0 && !e.inFlight && !e.queued && now >= e.due) {
      e.queued = true;
      queue.push(key);
    }
  }
  pump();
}

function ensureTicker() {
  if (ticker || typeof window === "undefined") return;
  ticker = setInterval(() => {
    let live = false;
    for (const e of entries.values()) if (e.subs.size > 0) live = true;
    if (!live && ticker) {
      clearInterval(ticker);
      ticker = null;
      return;
    }
    enqueueDue();
  }, 1_000);
}

function seeded(seed: QuoteSeed, key: string | null): Quote | undefined {
  if (!key) return undefined;
  const q = seed.quotes[key];
  // Only while fresh: a stale server quote must never pass for a live one.
  return q && Date.now() - seed.at < SEED_FRESH_MS ? q : undefined;
}

function subscribe(key: string, req: QuoteRequest, onChange: () => void, seed: QuoteSeed): () => void {
  let e = entries.get(key);
  if (!e) {
    const s = seeded(seed, key);
    // A fresh server quote fills the cell now; the next fetch is due when it would have expired.
    e = { req, data: s, fetchedAt: s ? seed.at : 0, due: s ? seed.at + REFRESH_MS : 0, inFlight: false, queued: false, subs: new Set(), drop: null };
    entries.set(key, e);
  }
  if (e.drop) {
    clearTimeout(e.drop);
    e.drop = null;
  }
  e.subs.add(onChange);
  ensureTicker();
  // First viewer: fetch on the next microtask so a whole render's worth of cells is queued together.
  queueMicrotask(enqueueDue);
  const entry = e;
  return () => {
    entry.subs.delete(onChange);
    if (entry.subs.size === 0) {
      entry.drop = setTimeout(() => {
        if (entry.subs.size === 0) entries.delete(key);
      }, KEEP_MS);
    }
  };
}

/**
 * True when a quote made at `quotedChance` `ageMs` ago should be asked again early because the
 * chance at the live mark is now `liveChance` (see NUDGE_DRIFT).
 */
export function needsNudge(quotedChance: number, liveChance: number, ageMs: number): boolean {
  if (!Number.isFinite(quotedChance) || !Number.isFinite(liveChance)) return false;
  return ageMs >= NUDGE_MIN_AGE_MS && Math.abs(quotedChance - liveChance) >= NUDGE_DRIFT;
}

function nudge(key: string, liveChance: number) {
  const e = entries.get(key);
  if (!e || !e.data || e.inFlight || e.queued) return;
  if (!needsNudge(e.data.chance, liveChance, Date.now() - e.fetchedAt)) return;
  e.due = 0;
  enqueueDue();
}

/** Inverse of quoteKey (so the subscription depends on the key string alone). */
function fromKey(key: string): QuoteRequest {
  const [symbol = "", direction, upper, lower, stake, wallet] = key.split("|");
  return {
    symbol,
    direction: direction === "down" ? "down" : "up",
    upper: Number(upper),
    lower: Number(lower),
    stake: Number(stake),
    ...(wallet ? { wallet } : {}),
  };
}

/**
 * The live quote for `req` (shared with every other caller asking the same thing); null pauses.
 * `liveChance`: the chance the caller shows at the live mark; a quote that drifted from it is
 * refreshed early (needsNudge).
 */
export function useSharedQuote(req: QuoteRequest | null, liveChance?: number): Quote | undefined {
  const key = req ? quoteKey(req) : null;
  const seed = useContext(QuoteSeedContext);
  useEffect(() => {
    if (key && liveChance !== undefined) nudge(key, liveChance);
  });
  const sub = useCallback((onChange: () => void) => (key ? subscribe(key, fromKey(key), onChange, seed) : () => {}), [key, seed]);
  return useSyncExternalStore(
    sub,
    () => (key ? (entries.get(key)?.data ?? seeded(seed, key)) : undefined),
    // Server render and hydration: the server's own quote, so both paint the same numbers.
    () => (key ? seed.quotes[key] : undefined),
  );
}

/** $10 "up" quote for a level pair: the request every Markets cell makes. */
export function useTenDollarQuote(
  symbol: string | undefined,
  levels: { upper: number; lower: number } | null,
  liveChance?: number,
): Quote | undefined {
  return useSharedQuote(symbol && levels ? { symbol, direction: "up", upper: levels.upper, lower: levels.lower, stake: 10 } : null, liveChance);
}
