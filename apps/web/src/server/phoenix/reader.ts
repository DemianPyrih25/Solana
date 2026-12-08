/**
 * Read-only Phoenix REST access used by the API routes.
 *
 * GET only. Transaction-builder routes (/v1/ix/*) are deliberately not reachable from here:
 * building orders belongs to POST /api/bets after Phase 0 (PLAN §7.3, §8.1).
 *
 * Integrator: when @before/phoenix ships its typed client, implement PhoenixReader on top of it
 * (or replace createHttpPhoenixReader) and keep this interface for the routes and tests.
 */
import type {
  ApiCandle,
  ExchangeMarketConfig,
  ExchangeStatusView,
  FundingRateHistoryResponse,
  MarkPriceResponse,
} from "./types";

export interface PhoenixReader {
  markets(): Promise<ExchangeMarketConfig[]>;
  exchangeStatus(): Promise<ExchangeStatusView>;
  markPrice(symbol: string): Promise<MarkPriceResponse>;
  /** The latest `limit` candles, or the `limit` candles up to `endTime` (ms, inclusive) for older history. */
  candles(symbol: string, opts: { timeframe: string; limit: number; endTime?: number }): Promise<ApiCandle[]>;
  fundingRates(symbol: string, opts: { limit: number }): Promise<FundingRateHistoryResponse>;
}

export class PhoenixHttpError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    message: string,
  ) {
    super(message);
    this.name = "PhoenixHttpError";
  }
}

export interface HttpReaderOptions {
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Wait before the single retry of a transient failure (default 300 ms). */
  retryDelayMs?: number;
}

export function createHttpPhoenixReader(opts: HttpReaderOptions): PhoenixReader {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8_000;
  const retryDelayMs = opts.retryDelayMs ?? 300;

  async function get<T>(path: string, query?: Record<string, string | number>): Promise<T> {
    if (path.startsWith("/v1/ix/")) {
      throw new PhoenixHttpError(0, path, "Transaction builders are not reachable from the read-only reader.");
    }
    const qs = query
      ? "?" + new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString()
      : "";
    try {
      return await once<T>(path, qs);
    } catch (err) {
      // One quiet retry for transient failures (network drop, 429, 5xx). Read-only GET, so it is safe.
      const status = err instanceof PhoenixHttpError ? err.status : 0;
      if (status !== 0 && status !== 429 && status < 500) throw err;
      await new Promise((r) => setTimeout(r, retryDelayMs));
      return once<T>(path, qs);
    }
  }

  async function once<T>(path: string, qs: string): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}${qs}`, {
        method: "GET",
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new PhoenixHttpError(0, path, `Phoenix request failed: ${(err as Error).message}`);
    }
    if (!res.ok) throw new PhoenixHttpError(res.status, path, `Phoenix GET ${path} returned ${res.status}`);
    try {
      return (await res.json()) as T;
    } catch (err) {
      // A body cut off by the timeout or a non-JSON error page is still "Phoenix unavailable" (502), not a 500.
      throw new PhoenixHttpError(res.status, path, `Phoenix GET ${path} sent an unreadable body: ${(err as Error).message}`);
    }
  }

  const enc = encodeURIComponent;
  return {
    markets: () => get<ExchangeMarketConfig[]>("/v1/view/exchange/markets"),
    exchangeStatus: () => get<ExchangeStatusView>("/v1/view/exchange/status"),
    markPrice: (symbol) => get<MarkPriceResponse>(`/v1/market/${enc(symbol)}/mark-price`),
    candles: (symbol, { timeframe, limit, endTime }) =>
      get<ApiCandle[]>(`/v1/candles/${enc(symbol)}`, endTime === undefined ? { timeframe, limit } : { timeframe, limit, endTime }),
    fundingRates: (symbol, { limit }) => get<FundingRateHistoryResponse>(`/v1/funding/${enc(symbol)}/rates`, { limit }),
  };
}
