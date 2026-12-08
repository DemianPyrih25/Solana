/**
 * Typed client for the PUBLIC, read-only Phoenix REST endpoints Before uses
 * (PLAN §4.1, §4.9, §7.4, §7.6). GET only. Transaction builders (/v1/ix/*) are
 * intentionally absent; see ./orders.ts for the Phase 0 TODO.
 */
import { TtlCache } from "./cache";
import { createHttpClient, seg, type FetchLike, type HttpClient, type HttpOptions } from "./http";
import type {
  ApiCandle,
  CandleTimeframe,
  ExchangeMarketConfig,
  ExchangeStatusView,
  FundingOverviewResponse,
  FundingRateHistoryResponse,
  LatestMarketStatsResponse,
  MarketStatsHistoryResponse,
  MarkPriceResponse,
  OrderbookView,
  PositionsPage,
  PositionStatus,
  PositionSummary,
  StatsTimeframe,
  TraderStateSnapshotResponse,
} from "./types";

export const PHOENIX_API_BASE = "https://perp-api.phoenix.trade" as const;

/** Cache TTLs in ms. 0 = never cached. Defaults follow PLAN §7.4 (markets 60 s, candles 5 s). */
export interface CacheTtls {
  markets: number;
  candles: number;
  exchangeStatus: number;
  funding: number;
  markPrice: number;
  stats: number;
  orderbook: number;
}

export const DEFAULT_CACHE_TTLS: CacheTtls = {
  markets: 60_000,
  candles: 5_000,
  exchangeStatus: 10_000,
  funding: 60_000,
  // Live values: uncached by default (quotes/builds must use a fresh mark, PLAN §7.4 rule).
  markPrice: 0,
  stats: 0,
  orderbook: 0,
};

export interface PhoenixClientOptions extends Partial<Omit<HttpOptions, "baseUrl" | "fetch">> {
  baseUrl?: string;
  fetch?: FetchLike;
  /** Override some TTLs, or `false` to disable caching entirely. */
  cache?: Partial<CacheTtls> | false;
  /** Share a cache between clients (e.g. module-level in a Next route). */
  cacheStore?: TtlCache;
  now?: () => number;
}

/** Signal for a single call. */
export interface CallOptions {
  signal?: AbortSignal;
}

export interface CandlesQuery extends CallOptions {
  timeframe: CandleTimeframe;
  /** Max candles (API default 2500). PLAN σ uses timeframe 1h, limit 720. */
  limit?: number;
  /** Unix ms. */
  startTime?: number;
  /** Unix ms. */
  endTime?: number;
}

export interface StatsQuery extends CallOptions {
  timeframe?: StatsTimeframe;
  limit?: number;
  /** ISO 8601 or Date. Defaults to 1 h ago on the server. */
  startTime?: string | Date;
  endTime?: string | Date;
}

export interface FundingRatesQuery extends CallOptions {
  /** Unix ms. Server default: now − 7 days. */
  startTime?: number;
  endTime?: number;
  /** Server default 1000, max 10000. */
  limit?: number;
}

export interface FundingOverviewQuery extends CallOptions {
  startTime?: number;
  endTime?: number;
  /** Server default 500, max 5000. */
  perMarketLimit?: number;
}

export interface PositionsQuery extends CallOptions {
  /** Required by the API. Before always uses 0 (PLAN §4.6 `pdaIndex`). */
  traderPdaIndex?: number;
  marketSymbol?: string;
  status?: PositionStatus;
  /** Max 50. */
  limit?: number;
  cursor?: string;
}

export interface PhoenixClient {
  readonly baseUrl: string;
  getMarkets(opts?: CallOptions): Promise<ExchangeMarketConfig[]>;
  getMarket(symbol: string, opts?: CallOptions): Promise<ExchangeMarketConfig>;
  getExchangeStatus(opts?: CallOptions): Promise<ExchangeStatusView>;
  /** Current mark price (P0). Throws if the API has no mark price for the market. */
  getMarkPrice(symbol: string, opts?: CallOptions): Promise<number>;
  getMarkPriceRaw(symbol: string, opts?: CallOptions): Promise<MarkPriceResponse>;
  getLatestStats(symbol: string, opts?: CallOptions): Promise<LatestMarketStatsResponse>;
  getStatsHistory(symbol: string, query?: StatsQuery): Promise<MarketStatsHistoryResponse>;
  getOrderbook(symbol: string, opts?: CallOptions): Promise<OrderbookView>;
  /** Oldest first; the last candle is the current, partial one. */
  getCandles(symbol: string, query: CandlesQuery): Promise<ApiCandle[]>;
  getFundingRates(symbol: string, query?: FundingRatesQuery): Promise<FundingRateHistoryResponse>;
  getFundingOverview(query?: FundingOverviewQuery): Promise<FundingOverviewResponse>;
  getPositions(userPubkey: string, query?: PositionsQuery): Promise<PositionsPage>;
  /** Follows `nextCursor` up to `maxPages` pages (default 5 × 50). */
  getAllPositions(userPubkey: string, query?: Omit<PositionsQuery, "cursor"> & { maxPages?: number }): Promise<PositionSummary[]>;
  getPosition(userPubkey: string, positionId: string, opts?: CallOptions & { traderPdaIndex?: number }): Promise<PositionSummary>;
  getTraderState(authority: string, opts?: CallOptions & { traderPdaIndex?: number }): Promise<TraderStateSnapshotResponse>;
  /** Drops every cached response. */
  clearCache(): void;
}

const iso = (d: string | Date | undefined) => (d instanceof Date ? d.toISOString() : d);

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

export function createPhoenixClient(options: PhoenixClientOptions = {}): PhoenixClient {
  const { baseUrl = PHOENIX_API_BASE, cache, cacheStore, now, ...httpRest } = options;
  const http: HttpClient = createHttpClient({ ...httpRest, baseUrl });
  const ttls: CacheTtls =
    cache === false
      ? { markets: 0, candles: 0, exchangeStatus: 0, funding: 0, markPrice: 0, stats: 0, orderbook: 0 }
      : { ...DEFAULT_CACHE_TTLS, ...cache };
  const store = cacheStore ?? new TtlCache(now ? { now } : {});

  /** Cached GET. Keyed by URL path + query so different params never collide. */
  function cached<T>(ttl: number, path: string, query: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const q = query as Record<string, string | number | boolean | undefined>;
    if (ttl <= 0) return http.getJson<T>(path, { query: q, signal });
    const key = `${baseUrl}${path}?${JSON.stringify(q)}`;
    // The shared load ignores per-caller signals so one caller's abort can't fail the others;
    // each caller still stops waiting when its own signal aborts.
    return raceAbort(store.getOrLoad(key, ttl, () => http.getJson<T>(path, { query: q })) as Promise<T>, signal);
  }

  const client: PhoenixClient = {
    baseUrl,

    getMarkets: (o = {}) => cached(ttls.markets, "v1/view/exchange/markets", {}, o.signal),

    getMarket: (symbol, o = {}) => cached(ttls.markets, `v1/view/exchange/market/${seg(symbol)}`, {}, o.signal),

    getExchangeStatus: (o = {}) => cached(ttls.exchangeStatus, "v1/view/exchange/status", {}, o.signal),

    getMarkPriceRaw: (symbol, o = {}) => cached(ttls.markPrice, `v1/market/${seg(symbol)}/mark-price`, {}, o.signal),

    async getMarkPrice(symbol, o = {}) {
      const res = await client.getMarkPriceRaw(symbol, o);
      const price = res.markPrice?.price;
      if (typeof price !== "number" || !(price > 0)) throw new Error(`No mark price for ${symbol}`);
      return price;
    },

    getLatestStats: (symbol, o = {}) => cached(ttls.stats, `v1/market/${seg(symbol)}/stats/latest`, {}, o.signal),

    getStatsHistory: (symbol, q = {}) =>
      cached(
        ttls.stats,
        `v1/market/${seg(symbol)}/stats`,
        { timeframe: q.timeframe, limit: q.limit, start_time: iso(q.startTime), end_time: iso(q.endTime) },
        q.signal,
      ),

    getOrderbook: (symbol, o = {}) => cached(ttls.orderbook, `v1/view/orderbook/${seg(symbol)}`, {}, o.signal),

    getCandles: (symbol, q) =>
      cached(
        ttls.candles,
        `v1/candles/${seg(symbol)}`,
        { timeframe: q.timeframe, limit: q.limit, startTime: q.startTime, endTime: q.endTime },
        q.signal,
      ),

    getFundingRates: (symbol, q = {}) =>
      cached(
        ttls.funding,
        `v1/funding/${seg(symbol)}/rates`,
        { startTime: q.startTime, endTime: q.endTime, limit: q.limit },
        q.signal,
      ),

    getFundingOverview: (q = {}) =>
      cached(
        ttls.funding,
        "v1/funding/overview",
        { startTime: q.startTime, endTime: q.endTime, perMarketLimit: q.perMarketLimit },
        q.signal,
      ),

    // Positions and trader state are never cached: settlement reconciles on read (PLAN §7.6).
    getPositions: (userPubkey, q = {}) =>
      http.getJson<PositionsPage>(`v1/users/${seg(userPubkey)}/positions`, {
        query: {
          traderPdaIndex: q.traderPdaIndex ?? 0,
          marketSymbol: q.marketSymbol,
          status: q.status,
          limit: q.limit,
          cursor: q.cursor,
        },
        signal: q.signal,
      }),

    async getAllPositions(userPubkey, q = {}) {
      const { maxPages = 5, ...rest } = q;
      const out: PositionSummary[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const res = await client.getPositions(userPubkey, { limit: 50, ...rest, cursor });
        out.push(...res.data);
        if (!res.hasMore || !res.nextCursor) break;
        cursor = res.nextCursor;
      }
      return out;
    },

    getPosition: (userPubkey, positionId, o = {}) =>
      http.getJson<PositionSummary>(`v1/users/${seg(userPubkey)}/positions/${seg(positionId)}`, {
        query: { traderPdaIndex: o.traderPdaIndex ?? 0 },
        signal: o.signal,
      }),

    getTraderState: (authority, o = {}) =>
      http.getJson<TraderStateSnapshotResponse>(`v1/trader/state/${seg(authority)}`, {
        query: { traderPdaIndex: o.traderPdaIndex ?? 0 },
        signal: o.signal,
      }),

    clearCache: () => store.clear(),
  };
  return client;
}
