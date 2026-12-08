"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { Candle, MarketSummary, Quote } from "@/lib/api/types";
import { useCandles, useMarkets } from "@/lib/hooks/use-markets";
import { useQuote } from "@/lib/hooks/use-quote";
import { pct } from "@/lib/format";
import { headlineLevels, snap, type Levels } from "@/lib/levels";

/** The stake every onboarding example uses (the mockup's "$10"). */
export const EXAMPLE_STAKE = 10;

export interface LiveMarket {
  readonly market: MarketSummary | undefined;
  /** Latest Phoenix mark (falls back to the last 1h close). */
  readonly mark: number | undefined;
  readonly tick: number;
  /** Hourly closes, last 7 days (48 h on the sparkline fallback), with the live mark as the final point. */
  readonly closes: readonly number[];
  /** 1h candles: live, or the last good set this browser saw (≤ 12 h old) while Phoenix is rate-limited. */
  readonly candles: readonly Candle[];
  /**
   * What the chart line shows: "7d" of 1h candles (live or last good), "48h" of hourly closes from
   * the markets list (the candles endpoint is failing and nothing is cached), or null (nothing yet).
   */
  readonly history: "7d" | "48h" | null;
  /** Round headline levels ("$70 before $58?") around the mark. */
  readonly levels: Levels | null;
  readonly quote: Quote | undefined;
  /** "loading" until the first quote, "retrying" while /api/quote fails (429, 5xx) with nothing to show. */
  readonly quoteStatus: QuoteStatus;
  /** The 1h candles failed and none are cached (replays can't be drawn; retries every few seconds). */
  readonly candlesFailed: boolean;
  readonly markets: readonly MarketSummary[];
  readonly loading: boolean;
}

export type QuoteStatus = "ok" | "loading" | "retrying" | "idle";

/** Status of a quote resource: ok with data, retrying after an error with none, else loading. */
export function quoteStatusOf(r: {
  data: unknown;
  error: Error | undefined;
  loading: boolean;
}, requested: boolean): QuoteStatus {
  if (r.data !== undefined) return "ok";
  if (!requested) return "idle";
  if (r.error) return "retrying";
  return "loading";
}

const WEEK = 168;
const CACHE_KEY = "before-candles-1h:";
/** Last good candles are used for at most this long (the line then ends with the live mark). */
const CACHE_MAX_AGE_MS = 12 * 3_600_000;
/** Older than this, the live mark is appended instead of replacing the last close. */
const CACHE_FRESH_MS = 90 * 60_000;
const RETRY_MS = 4_000;

const noSubscribe = () => () => undefined;

/**
 * A quote that failed before any arrived (a 429 from a busy shared IP, a 5xx while Phoenix warms
 * up) retries after 1.5 s, then 3 s, instead of waiting for the next 5 s poll — so a first visit
 * shows numbers within a moment rather than a "retrying" state.
 */
export function useQuickRetry(r: {
  data: unknown;
  error: Error | undefined;
  reload: () => void;
}) {
  const { data, error, reload } = r;
  const tries = useRef(0);
  useEffect(() => {
    if (data !== undefined) {
      tries.current = 0;
      return;
    }
    if (!error || tries.current >= 2) return;
    const id = window.setTimeout(() => {
      tries.current += 1;
      reload();
    }, 1500 * 2 ** tries.current);
    return () => window.clearTimeout(id);
  }, [data, error, reload]);
}

function readCache(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parseCache(
  raw: string | null,
): { candles: Candle[]; stale: boolean } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { at?: unknown; candles?: unknown };
    if (typeof v.at !== "number" || !Array.isArray(v.candles)) return null;
    const age = Date.now() - v.at;
    if (age > CACHE_MAX_AGE_MS) return null;
    const candles = (v.candles as Candle[]).filter(
      (c) =>
        c &&
        Number.isFinite(c.time) &&
        Number.isFinite(c.close) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low),
    );
    return candles.length > 1 ? { candles, stale: age > CACHE_FRESH_MS } : null;
  } catch {
    return null;
  }
}

/**
 * Live data for an onboarding screen: the market's Phoenix mark, 7 days of 1h mark closes, round
 * headline levels and the engine's quote for a $10 bet on them (POST /api/quote, every 5 s).
 * Pass `levels` to quote other levels.
 *
 * The 1h candles are the first thing a new visitor sees, and Phoenix rate-limits them (502 / 429)
 * now and then. So: a failed load retries every 4 s (not at the 60 s poll); the last good set is
 * kept in this browser and shown meanwhile (real prices, ≤ 12 h old, with the live mark at the
 * end); with nothing cached the line falls back to the 48 h of hourly closes /api/markets carries.
 */
export function useLiveMarket(
  symbol = "SOL",
  override?: Levels | null,
): LiveMarket {
  const markets = useMarkets();
  const candles = useCandles(symbol, "1h");
  const list = markets.data?.markets;
  const market = list?.find((m) => m.symbol === symbol);
  const fresh = candles.data?.candles;
  const cacheKey = CACHE_KEY + symbol;
  const cachedRaw = useSyncExternalStore(
    noSubscribe,
    () => readCache(cacheKey),
    () => null,
  );
  const cached = useMemo(
    () => (fresh?.length ? null : parseCache(cachedRaw)),
    [fresh, cachedRaw],
  );
  const raw = fresh?.length ? fresh : cached?.candles;

  // Keep the last good set for the next visit (and the next rate-limited minute).
  useEffect(() => {
    if (!fresh || fresh.length < 2) return;
    try {
      window.localStorage.setItem(
        cacheKey,
        JSON.stringify({ at: Date.now(), candles: fresh.slice(-WEEK) }),
      );
    } catch {
      /* storage full or blocked: the live fetch still works */
    }
  }, [fresh, cacheKey]);

  // A failed first load retries soon instead of waiting for the 60 s poll.
  const { error: candleError, reload: reloadCandles } = candles;
  useEffect(() => {
    if (!candleError || fresh?.length) return;
    const id = window.setTimeout(reloadCandles, RETRY_MS);
    return () => window.clearTimeout(id);
  }, [candleError, fresh, reloadCandles]);

  const lastClose = raw && raw.length ? raw[raw.length - 1]?.close : undefined;
  const mark = market?.mark ?? lastClose;
  const tick = market?.tick ?? 0.01;
  const spark = market?.closes;

  const { closes, history } = useMemo((): {
    closes: number[];
    history: LiveMarket["history"];
  } => {
    if (raw && raw.length > 1) {
      const c = raw.slice(-WEEK).map((x) => x.close);
      if (mark !== undefined) {
        if (cached?.stale) c.push(mark);
        else c[c.length - 1] = mark;
      }
      return { closes: c, history: "7d" };
    }
    if (spark && spark.length > 1) {
      const c = spark.slice();
      if (mark !== undefined) c[c.length - 1] = mark;
      return { closes: c, history: "48h" };
    }
    return { closes: [], history: null };
  }, [raw, cached, spark, mark]);

  // Headline levels move only when the mark crosses a rounding boundary, so quotes stay stable.
  const auto = useMemo(() => (mark ? headlineLevels(mark) : null), [mark]);
  const levels = override === undefined ? auto : override;
  const quote = useQuote(
    levels && mark
      ? {
          symbol,
          direction: "up",
          upper: levels.upper,
          lower: levels.lower,
          stake: EXAMPLE_STAKE,
        }
      : null,
  );

  useQuickRetry(quote);

  return {
    market,
    mark,
    tick,
    closes,
    candles: raw ?? [],
    history,
    levels,
    quote: quote.data,
    quoteStatus: quoteStatusOf(quote, levels !== null && mark !== undefined),
    candlesFailed: !raw?.length && candles.error !== undefined,
    markets: list ?? [],
    loading: markets.loading || candles.loading,
  };
}

/** Distance chance (§4.2) b ÷ (a + b), and the two distances in dollars. */
export function fairOdds(
  mark: number,
  { upper, lower }: Levels,
): { a: number; b: number; chance: number } {
  const a = upper - mark;
  const b = mark - lower;
  return { a, b, chance: a + b > 0 ? b / (a + b) : Number.NaN };
}

/**
 * The "b ÷ (a + b) = X%" line for a quote, with distances rounded so the arithmetic on screen lands
 * on the quoted chance: 2 decimals (whole dollars from $1,000), more only when rounding would
 * shift the last digit of the percentage. `chance` is the engine's own figure, shown as is.
 */
export function chanceFormula(
  mark: number,
  { upper, lower }: Levels,
  chance: number,
): { a: string; b: string; text: string } {
  const a = upper - mark;
  const b = mark - lower;
  const shown = pct(chance);
  const base = Math.abs(mark) >= 1000 ? 0 : 2;
  let d = base;
  for (; d <= base + 3; d++) {
    const ar = Number(a.toFixed(d));
    const br = Number(b.toFixed(d));
    if (ar + br > 0 && pct(br / (ar + br)) === shown) break;
  }
  d = Math.min(d, base + 3);
  const f = (v: number) =>
    v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return { a: f(a), b: f(b), text: `${f(b)} ÷ (${f(a)} + ${f(b)}) = ${shown}` };
}

/** A price as the mockup writes distances: "8.17" (2 decimals under $1,000, else whole). */
export function plain(value: number): string {
  const d = Math.abs(value) >= 1000 ? 0 : 2;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

/** "Dec 6" / "11:00 UTC" for a unix-seconds time. */
export function utcDay(t: number): string {
  return new Date(t * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
export function utcTime(t: number): string {
  return `${new Date(t * 1000).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;
}

/** A level a person would pick near `value` (SOL ≈ $1 steps, ETH $10–50, BTC $500–1,000). */
export function roundLevel(value: number): number {
  const mag = 10 ** Math.floor(Math.log10(Math.max(value, 1e-9)));
  const step = value >= 10_000 ? mag / 10 : value >= 1000 ? mag / 20 : mag / 10;
  return snap(value, step);
}

export interface Replay {
  /** Index into `candles` where the example bet is placed, and where it settled. */
  readonly entry: number;
  readonly settle: number;
  readonly entryPrice: number;
  readonly levels: Levels;
  readonly outcome: "target" | "floor";
  /** Distances as fractions of the entry price. */
  readonly up: number;
  readonly down: number;
}

/**
 * Replays the real 1h mark history: a bet placed at an hourly close with round levels a / b away,
 * settled at the first later candle whose high reaches the target or whose low reaches the floor
 * (both in one candle counts as the floor, the conservative reading). Returns the first such bet
 * with the wanted outcome, preferring wider levels and later entries. Pure data, no invented prices.
 */
export function findReplay(
  candles: readonly Candle[],
  want: "target" | "floor",
  opts: { minEntry?: number; maxEntry?: number } = {},
): Replay | null {
  const n = candles.length;
  if (n < 24) return null;
  const pairs: [number, number][] = [
    [0.085, 0.06],
    [0.07, 0.05],
    [0.06, 0.06],
    [0.05, 0.04],
    [0.04, 0.04],
    [0.03, 0.03],
    [0.02, 0.02],
  ];
  const minEntry = opts.minEntry ?? Math.floor(n * 0.35);
  const maxEntry = opts.maxEntry ?? n - 8;
  for (const [up, down] of pairs) {
    for (let i = maxEntry; i >= minEntry; i--) {
      const c = candles[i];
      if (!c) continue;
      const entryPrice = c.close;
      const upper = roundLevel(entryPrice * (1 + up));
      const lower = roundLevel(entryPrice * (1 - down));
      if (!(upper > entryPrice && lower < entryPrice)) continue;
      for (let j = i + 1; j < n; j++) {
        const k = candles[j];
        if (!k) break;
        const hitFloor = k.low <= lower;
        const hitTarget = k.high >= upper;
        if (!hitFloor && !hitTarget) continue;
        const outcome = hitFloor ? "floor" : "target";
        if (outcome === want && j - i >= 4) {
          return {
            entry: i,
            settle: j,
            entryPrice,
            levels: { upper, lower },
            outcome,
            up: (upper - entryPrice) / entryPrice,
            down: (entryPrice - lower) / entryPrice,
          };
        }
        break;
      }
    }
  }
  return null;
}
