/**
 * Small typed client for our own API (PLAN §7.4). Every component goes through here; the server
 * contract (../api-types.ts) is mapped to the view shapes (./types.ts) by ./adapt.ts.
 *
 * Mock mode (NEXT_PUBLIC_USE_MOCKS, inlined at build time):
 *   "1" | "true"  → always serve mocks (no network);
 *   "fallback"    → call the API, serve mocks when the route is missing or unreachable;
 *   anything else (the default) → API only.
 * Results say where they came from, so screens can label mock data.
 */
import type * as S from "../api-types";
import { adaptCandles, adaptFeed, adaptGeo, adaptMarkets, adaptProof, adaptQuote, toQuoteRequestBody } from "./adapt";
import * as mock from "./mock";
import type {
  ApiErrorBody,
  CandlesResponse,
  GeoResponse,
  MarketsResponse,
  MyBetsResponse,
  ProofResponse,
  Quote,
  QuoteRequest,
  Timeframe,
} from "./types";

export type MockMode = "always" | "fallback" | "off";

export function mockModeFrom(raw: string | undefined): MockMode {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "1" || v === "true" || v === "yes" || v === "on") return "always";
  if (v === "fallback") return "fallback";
  return "off";
}

export const MOCK_MODE: MockMode = mockModeFrom(process.env.NEXT_PUBLIC_USE_MOCKS);

export type Source = "api" | "mock";

export interface Result<T> {
  readonly data: T;
  readonly source: Source;
}

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

/** Errors worth falling back on: the route does not exist yet, isn't implemented, or no network. */
function isMissingRoute(err: unknown): boolean {
  if (err instanceof ApiClientError) return err.status === 404 || err.status === 501 || err.code === "NOT_IMPLEMENTED";
  return err instanceof TypeError;
}

async function request<T>(path: string, init?: RequestInit & { signal?: AbortSignal }): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { accept: "application/json", ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers },
  });
  const text = await res.text();
  let body: unknown = undefined;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!res.ok) {
    const e = (body as Partial<ApiErrorBody> | undefined)?.error;
    throw new ApiClientError(res.status, e?.code ?? `HTTP_${res.status}`, e?.message ?? res.statusText ?? "Request failed");
  }
  return body as T;
}

async function withMock<T>(live: () => Promise<T>, fake: () => T, mode: MockMode = MOCK_MODE): Promise<Result<T>> {
  if (mode === "always") return { data: fakeOrThrow(fake), source: "mock" };
  if (mode === "off") return { data: await live(), source: "api" };
  try {
    return { data: await live(), source: "api" };
  } catch (err) {
    if (!isMissingRoute(err)) throw err;
    return { data: fakeOrThrow(fake), source: "mock" };
  }
}

/** Mock failures surface as the same error type the API would produce. */
function fakeOrThrow<T>(fake: () => T): T {
  try {
    return fake();
  } catch (err) {
    if (err instanceof mock.MockQuoteError) throw new ApiClientError(422, err.code, err.message);
    if (err instanceof mock.MockNotFound) throw new ApiClientError(404, "NOT_FOUND", err.message);
    throw err;
  }
}

export interface ClientOptions {
  readonly signal?: AbortSignal;
  readonly mode?: MockMode;
}

export const api = {
  geo: (o: ClientOptions = {}) =>
    withMock<GeoResponse>(async () => adaptGeo(await request<S.GeoResponse>("/api/geo", { signal: o.signal })), mock.mockGeo, o.mode),

  markets: (o: ClientOptions = {}) =>
    withMock<MarketsResponse>(
      async () => adaptMarkets(await request<S.MarketsResponse>("/api/markets", { signal: o.signal })),
      () => mock.mockMarkets(),
      o.mode,
    ),

  /** The latest `limit` candles; with `before` (unix s) the `limit` candles opening before it (older history). */
  candles: (symbol: string, timeframe: Timeframe, limit: number, o: ClientOptions & { readonly before?: number } = {}) =>
    withMock<CandlesResponse>(
      async () =>
        adaptCandles(
          await request<S.CandlesResponse>(
            `/api/markets/${encodeURIComponent(symbol)}/candles?timeframe=${timeframe}&limit=${limit}${o.before === undefined ? "" : `&before=${Math.floor(o.before)}`}`,
            { signal: o.signal },
          ),
          timeframe,
        ),
      () => {
        const r = mock.mockCandles(symbol, timeframe, limit);
        // The mock is one fixed stretch: nothing older than what it already served.
        const before = o.before;
        return before === undefined ? r : { ...r, candles: r.candles.filter((c) => c.time < before) };
      },
      o.mode,
    ),

  quote: (body: QuoteRequest, o: ClientOptions = {}) =>
    withMock<Quote>(
      async () =>
        adaptQuote(
          await request<S.QuoteResponse>("/api/quote", { method: "POST", body: JSON.stringify(toQuoteRequestBody(body)), signal: o.signal }),
        ),
      () => mock.mockQuote(body),
      o.mode,
    ),

  /**
   * No wallet → nothing to fetch (the screen shows its empty state). With a wallet the route is
   * still a 501 stub until bets exist (Phase 2); its shape is adapted here once it ships.
   */
  myBets: (wallet: string | null, o: ClientOptions = {}) =>
    withMock<MyBetsResponse>(
      async () =>
        wallet ? request<MyBetsResponse>(`/api/me/bets?wallet=${encodeURIComponent(wallet)}`, { signal: o.signal }) : { bets: [] },
      () => mock.mockMyBets(),
      o.mode,
    ),

  proof: (o: ClientOptions = {}) =>
    withMock<ProofResponse>(
      async () => adaptProof(await request<S.ProofResponse>("/api/proof", { signal: o.signal })),
      () => mock.mockProof(),
      o.mode,
    ),

  /** Public real-bet strip on the landing page (§5.2 F0): privacy-bucketed rows plus the /proof totals. */
  feed: (o: ClientOptions = {}) =>
    withMock<ProofResponse>(
      async () => {
        const [feed, proof] = await Promise.all([
          request<S.FeedResponse>("/api/feed", { signal: o.signal }),
          request<S.ProofResponse>("/api/proof", { signal: o.signal }),
        ]);
        return adaptFeed(feed, proof);
      },
      () => mock.mockProof(),
      o.mode,
    ),
};
