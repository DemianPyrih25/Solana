"use client";

import { useMemo, useState } from "react";
import { api } from "@/lib/api/client";
import type { Candle, MarketSummary } from "@/lib/api/types";
import { CANDLE_LIMIT } from "@/lib/hooks/use-markets";
import { useResource } from "@/lib/hooks/use-resource";

/** Hourly closes from the markets feed (oldest first, ending at the current hour) as flat 1h candles. */
export function candlesFromCloses(closes: readonly number[], asOf: string | undefined): readonly Candle[] {
  if (closes.length < 2) return [];
  const hour = Math.floor((Date.parse(asOf ?? "") || Date.now()) / 3_600_000) * 3600;
  return closes.map((c, i) => ({ time: hour - (closes.length - 1 - i) * 3600, open: c, high: c, low: c, close: c }) as Candle);
}

/**
 * The 09 chart's 1h Phoenix candles. Phoenix often refuses the first request (rate limits, 502), so:
 * retried every 5 s until it answers (then every minute), and in the meantime the markets feed's
 * hourly closes (the same 48 h the My bets sparks show) draw the chart straight away. `shared`
 * (the example preview's own feed) replaces the request entirely.
 */
export function useBetCandles(symbol: string, market: MarketSummary | undefined, asOf: string | undefined, shared?: { candles: readonly Candle[] | undefined }) {
  const [failed, setFailed] = useState(false);
  const res = useResource(shared ? null : `bet-candles:${symbol}:1h`, (signal) => api.candles(symbol, "1h", CANDLE_LIMIT["1h"], { signal }), {
    refreshMs: failed ? 5_000 : 60_000,
  });
  const nowFailed = res.error !== undefined && !res.data?.candles.length;
  if (!shared && nowFailed !== failed) setFailed(nowFailed);

  const own = shared ? shared.candles : res.data?.candles;
  const closes = market?.closes;
  const fallback = useMemo(() => candlesFromCloses(closes ?? [], asOf), [closes, asOf]);
  const candles = own?.length ? own : fallback;
  return {
    candles,
    /** "closes": drawn from the hourly closes while the candles load (≤ 48 h, no highs/lows). */
    source: own?.length ? ("candles" as const) : fallback.length ? ("closes" as const) : null,
    /** Nothing to draw yet and the last request failed. */
    failed: !candles.length && (shared ? false : nowFailed),
    reload: res.reload,
  };
}
