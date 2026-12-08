"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Result, Source } from "../api/client";

export interface ResourceState<T> {
  readonly data: T | undefined;
  readonly source: Source | undefined;
  readonly error: Error | undefined;
  /** True until the first response (success or error). */
  readonly loading: boolean;
  readonly reload: () => void;
}

/**
 * Fetch-on-mount with optional polling. `key` changes refetch; stale responses are dropped.
 * Keeps the last good data while refreshing, so polling never flashes a skeleton.
 */
export function useResource<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<Result<T>>,
  options: { refreshMs?: number } = {},
): ResourceState<T> {
  const [state, setState] = useState<{ data?: T; source?: Source; error?: Error; loading: boolean; key: string | null }>({
    loading: key !== null,
    key,
  });
  const [tick, setTick] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  // Reset when the key changes (render-time state adjustment, no effect needed).
  if (state.key !== key) setState({ loading: key !== null, key });

  useEffect(() => {
    if (key === null) return;
    const ctrl = new AbortController();
    loadRef.current(ctrl.signal).then(
      (r) => {
        if (!ctrl.signal.aborted) setState({ data: r.data, source: r.source, loading: false, key });
      },
      (err: unknown) => {
        if (ctrl.signal.aborted) return;
        setState((s) => ({ ...s, error: err instanceof Error ? err : new Error(String(err)), loading: false, key }));
      },
    );
    return () => ctrl.abort();
  }, [key, tick]);

  const { refreshMs } = options;
  useEffect(() => {
    if (key === null || !refreshMs) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") setTick((t) => t + 1);
    }, refreshMs);
    return () => window.clearInterval(id);
  }, [key, refreshMs]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data: state.data, source: state.source, error: state.error, loading: state.loading, reload };
}
