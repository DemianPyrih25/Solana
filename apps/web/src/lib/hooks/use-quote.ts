"use client";

import { api } from "../api/client";
import type { QuoteRequest } from "../api/types";
import { useDebounced } from "./use-debounced";
import { useResource } from "./use-resource";

/**
 * POST /api/quote on change (debounced 150 ms) and every 5 s (PLAN §5.2 F5).
 * Pass null to pause (e.g. invalid levels).
 */
export function useQuote(req: QuoteRequest | null) {
  const settled = useDebounced(req, 150);
  const key = settled ? JSON.stringify(settled) : null;
  return useResource(key, (signal) => {
    if (!settled) throw new Error("no request");
    return api.quote(settled, { signal });
  }, { refreshMs: 5_000 });
}
