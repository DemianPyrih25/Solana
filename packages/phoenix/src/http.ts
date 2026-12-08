/**
 * Minimal JSON transport: per-attempt timeout, retries with exponential backoff + jitter,
 * and `Retry-After` support (the API exposes that header via CORS).
 *
 * GET for reads; POST only for Phoenix's instruction BUILDER routes (`/v1/ix/*`,
 * `/v1/exchange/build-register-ixs`), which return unsigned instructions, and for
 * `send-register-ixs`, which relays a transaction the USER already signed (PLAN §5.2 F2).
 * Builder POSTs have no side effects, so they retry like GETs; pass `{ retry: false }` for the relay.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  baseUrl: string;
  fetch?: FetchLike;
  /** Per-attempt timeout. Default 8000 ms. */
  timeoutMs?: number;
  /** Extra attempts after the first. Default 2 (so up to 3 requests). */
  retries?: number;
  /** First backoff delay. Default 250 ms; doubles each retry. */
  backoffMs?: number;
  /** Cap for any single wait, including `Retry-After`. Default 5000 ms. */
  maxBackoffMs?: number;
  /** Extra request headers. */
  headers?: Record<string, string>;
  /** Injection points for tests. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export type QueryValue = string | number | boolean | null | undefined;
export type Query = Record<string, QueryValue>;

export interface RequestOptions {
  query?: Query;
  /** Caller cancellation; an aborted request is never retried. */
  signal?: AbortSignal;
}

export interface PostOptions extends RequestOptions {
  /** Default true. Set false for requests that must not be repeated (send-register-ixs). */
  retry?: boolean;
}

/** HTTP statuses worth retrying (transient). Everything else fails fast. */
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export class PhoenixApiError extends Error {
  override readonly name = "PhoenixApiError";
  constructor(
    message: string,
    /** HTTP status, or undefined for network errors / timeouts. */
    readonly status: number | undefined,
    readonly url: string,
    /** Parsed JSON body, raw text, or undefined. */
    readonly body: unknown,
    readonly retryable: boolean,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const url = new URL(path, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/**
 * Encodes one path segment (symbols, pubkeys, ids). encodeURIComponent leaves "." and ".." intact,
 * and URL resolution would then walk up the path (`v1/users/../…`), so those (and "") are refused.
 */
export const seg = (value: string | number): string => {
  const s = String(value);
  if (s === "" || s === "." || s === "..") throw new RangeError(`invalid path segment: "${s}"`);
  return encodeURIComponent(s);
};

/** Parses `Retry-After` (seconds or HTTP date) into ms; undefined if absent/invalid. */
export function parseRetryAfter(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/** JSON replacer: Phoenix builder fields are JSON numbers; a bigint outside 2^53 is a bug, not a value to round. */
function bigintAsNumber(_key: string, value: unknown): unknown {
  if (typeof value !== "bigint") return value;
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError(`${_key}: ${value} is not a safe JSON integer`);
  return n;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface HttpClient {
  getJson<T>(path: string, options?: RequestOptions): Promise<T>;
  /** JSON body in, JSON out. Same error/retry semantics as {@link HttpClient.getJson}. */
  postJson<T>(path: string, body: unknown, options?: PostOptions): Promise<T>;
  readonly baseUrl: string;
}

export function createHttpClient(options: HttpOptions): HttpClient {
  const {
    baseUrl,
    timeoutMs = 8000,
    retries = 2,
    backoffMs = 250,
    maxBackoffMs = 5000,
    headers = {},
    sleep = defaultSleep,
    random = Math.random,
  } = options;
  const doFetch: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  const backoff = (attempt: number) => {
    const exp = Math.min(maxBackoffMs, backoffMs * 2 ** attempt);
    return Math.round(exp * (0.5 + random() / 2)); // "equal jitter": 50–100% of exp
  };

  async function attemptOnce(url: string, signal: AbortSignal | undefined, body?: string): Promise<Response> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      return await doFetch(
        url,
        body === undefined
          ? { method: "GET", headers: { accept: "application/json", ...headers }, signal: combined }
          : {
              method: "POST",
              headers: { accept: "application/json", "content-type": "application/json", ...headers },
              body,
              signal: combined,
            },
      );
    } catch (cause) {
      if (signal?.aborted) {
        throw new PhoenixApiError(`Request aborted: ${url}`, undefined, url, undefined, false, { cause });
      }
      const timedOut = timeout.aborted;
      const message = timedOut ? `Timed out after ${timeoutMs} ms: ${url}` : `Network error: ${url}`;
      throw new PhoenixApiError(message, undefined, url, undefined, true, { cause });
    }
  }

  async function readBody(res: Response): Promise<unknown> {
    const text = await res.text();
    if (text === "") return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  async function requestJson<T>(path: string, req: PostOptions, requestBody?: string): Promise<T> {
    const url = buildUrl(baseUrl, path, req.query);
    let lastError: PhoenixApiError | undefined;
    const maxRetries = req.retry === false ? 0 : retries;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let waitMs: number | undefined;
      try {
        const res = await attemptOnce(url, req.signal, requestBody);
        const body = await readBody(res);
        if (res.ok) {
          if (typeof body === "string" || body === undefined) {
            throw new PhoenixApiError(`Expected JSON from ${url}`, res.status, url, body, false);
          }
          return body as T;
        }
        const retryable = RETRYABLE_STATUS.has(res.status);
        const detail =
          body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : body;
        lastError = new PhoenixApiError(
          `Phoenix ${res.status} for ${url}${detail ? `: ${String(detail).slice(0, 200)}` : ""}`,
          res.status,
          url,
          body,
          retryable,
        );
        if (retryable) waitMs = parseRetryAfter(res.headers.get("retry-after"));
      } catch (err) {
        if (!(err instanceof PhoenixApiError)) throw err;
        lastError = err;
      }

      if (!lastError.retryable || attempt === maxRetries || req.signal?.aborted) throw lastError;
      await sleep(Math.min(maxBackoffMs, waitMs ?? backoff(attempt)));
    }
    // Unreachable: the loop either returns or throws.
    throw lastError ?? new PhoenixApiError(`Request failed: ${url}`, undefined, url, undefined, false);
  }

  const getJson = <T>(path: string, req: RequestOptions = {}) => requestJson<T>(path, req);
  const postJson = async <T>(path: string, body: unknown, req: PostOptions = {}) =>
    requestJson<T>(path, req, JSON.stringify(body, bigintAsNumber));

  return { getJson, postJson, baseUrl };
}
