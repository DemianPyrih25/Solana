/**
 * Calls for the My Bets / share / stats pages (PLAN §7.4): cash-out build, the public share view and
 * /api/stats. Server shapes from ../api-types.ts; errors surface as {@link ApiClientError}. Never
 * mocked: cash-out moves real money and share/stats show real bets only.
 */
import type { BetCloseResponse, ShareResponse, StatsResponse } from "../api-types";
import { ApiClientError, type Result } from "./client";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      cache: "no-store",
      ...init,
      headers: { accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers },
    });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    throw new ApiClientError(0, "NETWORK", "Can't reach Before right now. Check your connection and try again.");
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    const e = (body as { error?: { code?: string; message?: string } } | undefined)?.error;
    throw new ApiClientError(res.status, e?.code ?? `HTTP_${res.status}`, e?.message ?? res.statusText ?? "Request failed");
  }
  return body as T;
}

const live = async <T>(p: Promise<T>): Promise<Result<T>> => ({ data: await p, source: "api" });

export const pagesApi = {
  /** POST /api/bets/:id/close → unsigned cash-out / collect tx for the wallet to sign (§7.3). */
  closeBet: (betId: string, wallet: string) =>
    call<BetCloseResponse>(`/api/bets/${encodeURIComponent(betId)}/close`, { method: "POST", body: JSON.stringify({ wallet }) }),
  share: (code: string, signal?: AbortSignal) => live(call<ShareResponse>(`/api/share/${encodeURIComponent(code)}`, signal ? { signal } : {})),
  stats: (signal?: AbortSignal) => live(call<StatsResponse>("/api/stats", signal ? { signal } : {})),
};
