"use client";

import { useMemo } from "react";
import { useResource } from "@/lib/hooks/use-resource";
import { betWindow, pointsOf, type PricePathResponse, type PricePoint } from "@/lib/price-path";

/** GET /api/markets/:symbol/path (read-only, our own route; never a Phoenix transaction builder). */
async function fetchPath(url: string, signal: AbortSignal): Promise<{ data: PricePathResponse; source: "api" }> {
  const res = await fetch(url, { signal, headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Price history unavailable (${res.status})`);
  return { data: (await res.json()) as PricePathResponse, source: "api" };
}

export interface PricePathState {
  /** Recorded closes, oldest first (empty while loading or on error). */
  readonly points: readonly PricePoint[];
  readonly timeframe: string | null;
  readonly loading: boolean;
  /** The request failed, or Phoenix had no candles for the window. */
  readonly failed: boolean;
}

function stateOf(r: { data: PricePathResponse | undefined; error: Error | undefined; loading: boolean }, enabled: boolean): PricePathState {
  const points = pointsOf(r.data);
  return {
    points,
    timeframe: r.data?.timeframe ?? null,
    loading: enabled && r.loading && !r.data,
    failed: enabled && !r.loading && (r.error !== undefined ? !r.data : points.length === 0),
  };
}

/**
 * The recorded mark between a bet's entry and its close (ms). `max` downsamples on the server
 * (thumbnails: 64). Settled windows never change, so this asks once (the browser caches it too).
 */
export function useBetPricePath(symbol: string, openedMs: number, closedMs: number, opts: { max?: number; enabled?: boolean } = {}): PricePathState {
  const w = betWindow(openedMs, closedMs);
  const enabled = (opts.enabled ?? true) && w !== null;
  const max = opts.max ?? 1500;
  const url = w ? `/api/markets/${encodeURIComponent(symbol)}/path?from=${w.from}&to=${w.to}&max=${max}` : null;
  const r = useResource(enabled ? url : null, (signal) => fetchPath(url!, signal));
  const { data, error, loading } = r;
  return useMemo(() => stateOf({ data, error, loading }, enabled), [data, error, loading, enabled]);
}

/** The price so far: the last `seconds` of recorded marks up to now, refreshed every 30 s. */
export function useRecentPricePath(symbol: string, seconds: number, opts: { max?: number; enabled?: boolean } = {}): PricePathState {
  const enabled = opts.enabled ?? true;
  const url = `/api/markets/${encodeURIComponent(symbol)}/path?last=${Math.round(seconds)}&max=${opts.max ?? 1500}`;
  const r = useResource(enabled ? url : null, (signal) => fetchPath(url, signal), { refreshMs: 30_000 });
  const { data, error, loading } = r;
  return useMemo(() => stateOf({ data, error, loading }, enabled), [data, error, loading, enabled]);
}
