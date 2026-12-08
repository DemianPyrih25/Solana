import type { Timeframe } from "@/lib/api/types";

/** "#RRGGBB" or "#RRGGBBAA" → "rgba(r, g, b, a)"; `alpha` overrides the hex alpha. Canvas-safe. */
export function rgba(hex: string, alpha?: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const a = alpha ?? (h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(a * 1000) / 1000})`;
}

/** Seconds per bar for each timeframe. */
export const BAR_SECONDS: Record<Timeframe, number> = { "1m": 60, "5m": 300, "1h": 3600, "4h": 14_400, "1d": 86_400 };

/**
 * lightweight-charts draws timestamps as UTC. Shifting by the local offset makes the axis read in
 * the viewer's time zone; every formatter below then reads the shifted value with getUTC*.
 */
export function localShiftSeconds(): number {
  return -new Date().getTimezoneOffset() * 60;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Shifted unix seconds → "Dec 4". */
export function dayLabel(sec: number): string {
  const d = new Date(sec * 1000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** Shifted unix seconds → "18:05". */
export function timeLabel(sec: number): string {
  const d = new Date(sec * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Shifted unix seconds → "Dec 4, 18:05" (or "Dec 4" for daily bars). */
export function dateTimeLabel(sec: number, timeframe: Timeframe): string {
  return timeframe === "1d" ? `${dayLabel(sec)}, ${new Date(sec * 1000).getUTCFullYear()}` : `${dayLabel(sec)}, ${timeLabel(sec)}`;
}

/** Plain number at market precision with thousands separators: "61.33", "46,542". */
export function makePriceFormatter(decimals: number) {
  const f = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (p: number) => f.format(p);
}

/** Time-constant smoothing: how far to move towards a target this frame. */
export function approach(current: number, target: number, dtMs: number, tauMs: number): number {
  if (tauMs <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dtMs / tauMs));
}
