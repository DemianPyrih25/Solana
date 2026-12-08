import type { Candle } from "@/lib/api/types";

/** One chart bar in shifted (local-time) unix seconds; the line style draws `close`. */
export interface Bar {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** Candles → bars shifted by `shift` seconds, strictly ascending (duplicates and stragglers dropped). */
export function toBars(candles: readonly Candle[], shift: number): Bar[] {
  const rows: Bar[] = [];
  for (const c of candles) {
    const time = c.time + shift;
    const prev = rows[rows.length - 1];
    if (prev && time <= prev.time) continue;
    rows.push({ time, open: c.open, high: c.high, low: c.low, close: c.close });
  }
  return rows;
}

/**
 * Folds the live price into the bars: updates the last bar, or opens the next one when its period
 * has started (within three periods of the last bar). Old data (e.g. fixtures far in the past) is
 * left alone so today's price never gets grafted onto it: `null`.
 */
export function liveBar(last: Bar, price: number, nowSec: number, barSeconds: number, shift: number): { bar: Bar; append: boolean } | null {
  if (!(price > 0) || !(barSeconds > 0)) return null;
  const bucket = Math.floor(nowSec / barSeconds) * barSeconds + shift;
  if (bucket > last.time && bucket - last.time <= barSeconds * 3) {
    const open = last.close;
    return { bar: { time: bucket, open, high: Math.max(open, price), low: Math.min(open, price), close: price }, append: true };
  }
  if (nowSec + shift - last.time < barSeconds * 3) {
    return { bar: { ...last, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price }, append: false };
  }
  return null;
}
