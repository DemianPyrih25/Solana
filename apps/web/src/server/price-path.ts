/**
 * Recorded mark-price paths for GET /api/markets/:symbol/path (user item 1). Read-only: one GET
 * /v1/candles per window (endTime + limit, never more than MAX_PATH_POINTS candles), cached here.
 *
 * Cache: a window that ended more than a candle ago never changes, so it is kept for hours; a window
 * that reaches "now" (the "You're in" thumbnail) for 20 s. Bounded (oldest entries go first), and at
 * most a few Phoenix requests in flight at once, so a My bets page full of thumbnails can't flood it;
 * past MAX_QUEUED waiting loads a request is refused (503 "Busy") instead of queueing without limit.
 *
 * Keys: `from` and `to` are snapped to the window's candles (the open of the first and of the last
 * candle), so every second inside the same candles shares one entry. The candle set is exactly the
 * one the raw window selects, so the points are identical; the screens trim them to the bet's own
 * entry and exit times (lib/price-path.ts `recordedPath`).
 */
import { ApiError } from "./http";
import type { PhoenixReader } from "./phoenix/reader";
import type { MvpSymbol } from "./config";
import { toCandle } from "./views";
import { downsamplePoints, pathTimeframe, type PathTimeframe, type PricePoint } from "@/lib/price-path";

export interface RecordedPath {
  readonly timeframe: PathTimeframe;
  readonly frameSec: number;
  readonly from: number;
  readonly to: number;
  readonly points: readonly PricePoint[];
}

export interface PricePathService {
  /** Closes between `from` and `to` (unix s), downsampled to `max` points. */
  path(symbol: MvpSymbol, from: number, to: number, max: number): Promise<RecordedPath>;
}

const SETTLED_TTL_MS = 6 * 3_600_000;
const LIVE_TTL_MS = 20_000;
const MAX_ENTRIES = 400;
const MAX_IN_FLIGHT = 3;
/** Loads allowed to wait for a slot; past this the request gets 503 "Busy, try again." */
export const MAX_QUEUED = 20;

export function createPricePathService(phoenix: PhoenixReader, now: () => number = Date.now): PricePathService {
  const entries = new Map<string, { value: readonly PricePoint[]; expiresAt: number }>();
  const inflight = new Map<string, Promise<readonly PricePoint[]>>();
  let running = 0;
  const queue: (() => void)[] = [];

  const slot = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (running >= MAX_IN_FLIGHT) {
      if (queue.length >= MAX_QUEUED) throw new ApiError(503, "UPSTREAM_UNAVAILABLE", "Busy, try again.");
      await new Promise<void>((resolve) => queue.push(resolve));
    }
    running++;
    try {
      return await fn();
    } finally {
      running--;
      queue.shift()?.();
    }
  };

  /** `first` / `last`: the open times of the window's first and last candles (snapped). */
  async function load(symbol: MvpSymbol, timeframe: PathTimeframe, frameSec: number, count: number, first: number, last: number): Promise<readonly PricePoint[]> {
    const nowSec = now() / 1000;
    const raw = await slot(() => phoenix.candles(symbol, { timeframe, limit: count, endTime: last * 1000 }));
    return (Array.isArray(raw) ? raw : [])
      .map(toCandle)
      .filter((c) => c.time >= first && c.time <= last && Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.time - b.time)
      .map((c) => ({ time: Math.min(c.time + frameSec, Math.floor(nowSec)), price: c.close }));
  }

  return {
    async path(symbol, from, to, max) {
      const { timeframe, frameSec, count } = pathTimeframe(from, to);
      // The candles containing `from` and `to`: same candle set (and count) as the raw window.
      const first = Math.floor(from / frameSec) * frameSec;
      const last = Math.floor(to / frameSec) * frameSec;
      const key = `${symbol}:${timeframe}:${first}:${last}`;
      const hit = entries.get(key);
      let points: readonly PricePoint[];
      if (hit && hit.expiresAt > now()) points = hit.value;
      else {
        let p = inflight.get(key);
        if (!p) {
          p = load(symbol, timeframe, frameSec, count, first, last).finally(() => inflight.delete(key));
          inflight.set(key, p);
        }
        points = await p;
        // Ended over a candle ago: final. Otherwise the last candle is still moving.
        const settled = last + frameSec < now() / 1000 - 60;
        entries.delete(key);
        entries.set(key, { value: points, expiresAt: now() + (settled ? SETTLED_TTL_MS : LIVE_TTL_MS) });
        while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
      }
      return { timeframe, frameSec, from, to, points: downsamplePoints(points, max) };
    },
  };
}

/** One service per Phoenix reader (route handlers share it; tests get a fresh one with their own reader). */
const services = new WeakMap<PhoenixReader, PricePathService>();
export function pricePathService(phoenix: PhoenixReader, now: () => number): PricePathService {
  let s = services.get(phoenix);
  if (!s) {
    s = createPricePathService(phoenix, now);
    services.set(phoenix, s);
  }
  return s;
}
