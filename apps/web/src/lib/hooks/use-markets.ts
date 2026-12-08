"use client";

import { api } from "../api/client";
import type { Timeframe } from "../api/types";
import { useResource } from "./use-resource";

/** localStorage key for the last live marks we saw (13 Loading: the ticket keeps its prices while the mark loads). */
export const LAST_MARKS_KEY = "before-last-marks";

/** Remembers each coin's last live mark so a loading /m/[symbol] can show its default prices, never a fake chance. */
function rememberMarks(markets: readonly { symbol: string; mark: number }[]): void {
  try {
    const at = Date.now();
    const out: Record<string, { mark: number; at: number }> = {};
    for (const m of markets) if (m.mark > 0) out[m.symbol] = { mark: m.mark, at };
    window.localStorage.setItem(LAST_MARKS_KEY, JSON.stringify(out));
  } catch {
    // Private mode / storage full: the loading page just shows its plain skeleton.
  }
}

/** GET /api/markets, refreshed every 5 s for live marks. */
export function useMarkets(refreshMs = 5_000) {
  return useResource(
    "markets",
    (signal) =>
      api.markets({ signal }).then((r) => {
        if (r.source === "api") rememberMarks(r.data.markets);
        return r;
      }),
    { refreshMs },
  );
}

const REFRESH: Record<Timeframe, number> = { "1m": 10_000, "5m": 30_000, "1h": 60_000, "4h": 120_000, "1d": 300_000 };
export const CANDLE_LIMIT: Record<Timeframe, number> = { "1m": 240, "5m": 288, "1h": 168, "4h": 180, "1d": 120 };

/** Mark-price candles for the chart. */
export function useCandles(symbol: string | null, timeframe: Timeframe) {
  const key = symbol ? `${symbol}:${timeframe}` : null;
  return useResource(key, (signal) => api.candles(symbol ?? "", timeframe, CANDLE_LIMIT[timeframe], { signal }), {
    refreshMs: REFRESH[timeframe],
  });
}
