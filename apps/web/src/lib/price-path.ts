/**
 * Recorded price paths (user item 1): the Phoenix mark price between two moments, e.g. a bet's entry
 * and its close, for the settled-bet chart, its Summary card, the My bets thumbnails and the "You're
 * in" thumbnail. Pure helpers shared by GET /api/markets/:symbol/path and the screens.
 *
 * Timeframe: the finest candle that keeps the window at or under MAX_PATH_POINTS candles, so 1m for
 * anything up to ~25 h, then 5m, 15m, … A request never asks Phoenix for more than that many candles.
 */

export const PATH_TIMEFRAMES = [
  { timeframe: "1m", frameSec: 60 },
  { timeframe: "5m", frameSec: 300 },
  { timeframe: "15m", frameSec: 900 },
  { timeframe: "30m", frameSec: 1800 },
  { timeframe: "1h", frameSec: 3600 },
  { timeframe: "4h", frameSec: 14_400 },
  { timeframe: "1d", frameSec: 86_400 },
] as const;

export type PathTimeframe = (typeof PATH_TIMEFRAMES)[number]["timeframe"];

/** The most candles one path asks for (and the most points it returns). */
export const MAX_PATH_POINTS = 1500;
/** Longest window a path covers (1d candles: ≈ 4 years at the cap, far more than any bet). */
export const MAX_PATH_SPAN_SEC = 1000 * 86_400;
/** Longest "price so far" window (the "You're in" thumbnail asks for a few hours). */
export const MAX_RECENT_SEC = 7 * 86_400;

/** A recorded mark: unix seconds and the price. */
export interface PricePoint {
  readonly time: number;
  readonly price: number;
}

/** GET /api/markets/:symbol/path: the closes as [unix s, price] pairs, oldest first. */
export interface PricePathResponse {
  readonly symbol: string;
  readonly timeframe: PathTimeframe;
  readonly frameSec: number;
  /** The window asked for, unix seconds. */
  readonly from: number;
  readonly to: number;
  /** Each candle's mark close at its close time (the open candle: at "now"). */
  readonly points: readonly (readonly [number, number])[];
}

/** Candles in [from, to] for a frame: from the one containing `from` to the one containing `to`. */
export function candleCount(fromSec: number, toSec: number, frameSec: number): number {
  return Math.max(1, Math.floor(toSec / frameSec) - Math.floor(fromSec / frameSec) + 1);
}

/** The finest timeframe that keeps [from, to] at or under `max` candles (1d past that). */
export function pathTimeframe(fromSec: number, toSec: number, max = MAX_PATH_POINTS): { timeframe: PathTimeframe; frameSec: number; count: number } {
  for (const f of PATH_TIMEFRAMES) {
    const count = candleCount(fromSec, toSec, f.frameSec);
    if (count <= max) return { timeframe: f.timeframe, frameSec: f.frameSec, count };
  }
  const last = PATH_TIMEFRAMES[PATH_TIMEFRAMES.length - 1]!;
  return { timeframe: last.timeframe, frameSec: last.frameSec, count: Math.min(max, candleCount(fromSec, toSec, last.frameSec)) };
}

/**
 * At most `max` points, keeping the shape: the first and the last exactly, and in each bucket in
 * between its lowest and highest price in time order (so a spike to a level survives thumbnails).
 */
export function downsamplePoints<T extends PricePoint>(points: readonly T[], max: number): T[] {
  if (points.length <= max || max < 2) return [...points];
  if (max < 4) return [points[0]!, points[points.length - 1]!];
  const inner = points.slice(1, -1);
  const buckets = Math.floor((max - 2) / 2);
  const out: T[] = [points[0]!];
  for (let k = 0; k < buckets; k++) {
    const a = Math.floor((k * inner.length) / buckets);
    const b = Math.floor(((k + 1) * inner.length) / buckets);
    if (b <= a) continue;
    let lo = a;
    let hi = a;
    for (let i = a + 1; i < b; i++) {
      if (inner[i]!.price < inner[lo]!.price) lo = i;
      if (inner[i]!.price > inner[hi]!.price) hi = i;
    }
    if (lo === hi) out.push(inner[lo]!);
    else if (lo < hi) out.push(inner[lo]!, inner[hi]!);
    else out.push(inner[hi]!, inner[lo]!);
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** The response's pairs as points (non-finite prices dropped). */
export function pointsOf(r: Pick<PricePathResponse, "points"> | null | undefined): PricePoint[] {
  if (!r) return [];
  return r.points.filter(([t, p]) => Number.isFinite(t) && Number.isFinite(p) && p > 0).map(([time, price]) => ({ time, price }));
}

/**
 * A bet's recorded path: the entry, the recorded closes strictly between entry and exit, and the exit
 * (the level touched or the cash-out price) at its time. Null when the times are unusable.
 */
export function recordedPath(entry: PricePoint, exit: PricePoint, closes: readonly PricePoint[]): PricePoint[] | null {
  if (!(Number.isFinite(entry.time) && Number.isFinite(exit.time) && exit.time >= entry.time)) return null;
  const inside = closes.filter((p) => p.time > entry.time && p.time < exit.time).sort((a, b) => a.time - b.time);
  return [entry, ...inside, exit];
}

/** The [from, to] window (unix s) to ask for a bet that lived from `openedMs` to `closedMs`. */
export function betWindow(openedMs: number, closedMs: number): { from: number; to: number } | null {
  if (!Number.isFinite(openedMs) || !Number.isFinite(closedMs) || closedMs < openedMs) return null;
  return { from: Math.floor(openedMs / 1000), to: Math.ceil(closedMs / 1000) };
}
