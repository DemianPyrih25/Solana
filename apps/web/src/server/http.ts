/**
 * JSON response helpers and a uniform error envelope for every /api route:
 *   { "error": { "code": "SOME_CODE", "message": "Human readable", "details"?: ... } }
 */
import { ZodError } from "zod";
import { PhoenixHttpError } from "./phoenix/reader";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "FORBIDDEN_REGION"
  | "RATE_LIMITED"
  | "LEVELS_CROSSED"
  | "NOT_IMPLEMENTED"
  | "NOT_CONFIGURED"
  /** No database on this deploy (dbMode "off"): the real-bet routes are switched off. */
  | "REAL_BETS_DISABLED"
  | "UPSTREAM_UNAVAILABLE"
  | "INTERNAL"
  // Bet lifecycle (POST /api/bets, /submit, /close, /onboard, /attest)
  | "CONFLICT"
  | "QUOTE_EXPIRED"
  | "QUOTE_CHANGED"
  | "NOT_BETTABLE"
  | "ATTESTATION_REQUIRED"
  | "BET_EXISTS"
  | "POSITION_EXISTS"
  | "NEEDS_ONBOARDING"
  | "NOT_WHITELISTED"
  | "ACCOUNT_INACTIVE"
  | "NEEDS_FUNDING"
  | "UNSAFE_BET"
  | "SIMULATION_FAILED"
  | "TX_REJECTED"
  | "TX_MISMATCH"
  | "BAD_SIGNATURE"
  | "INVALID_STATE";

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: unknown };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const NO_STORE = { "cache-control": "no-store" } as const;

export function json<T>(data: T, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return Response.json(data, {
    status: init.status ?? 200,
    headers: { ...NO_STORE, ...init.headers },
  });
}

/** `api-key=…`-style credentials (Helius/OrbitFlare RPC URLs) that an upstream error message might echo. */
const CREDENTIAL_IN_TEXT = /((?:api[-_]?key|apikey|access[-_]?token|token|secret|password)=)[^&\s"'#\\]+/gi;

/** Strips credentials from error text and details before they reach a client (PLAN §7.8). */
export function redactSecrets<T>(value: T): T {
  if (value === undefined || value === null) return value;
  try {
    const text = JSON.stringify(value);
    if (text === undefined || !CREDENTIAL_IN_TEXT.test(text)) return value;
    CREDENTIAL_IN_TEXT.lastIndex = 0;
    return JSON.parse(text.replace(CREDENTIAL_IN_TEXT, "$1[redacted]")) as T;
  } catch {
    return value;
  } finally {
    CREDENTIAL_IN_TEXT.lastIndex = 0;
  }
}

export function errorResponse(err: ApiError): Response {
  const body: ApiErrorBody = {
    error: {
      code: err.code,
      message: redactSecrets(err.message),
      ...(err.details === undefined ? {} : { details: redactSecrets(err.details) }),
    },
  };
  return json(body, { status: err.status });
}

/**
 * `instanceof` alone is not enough here: the deps container lives on globalThis across dev hot
 * reloads and is shared by every route bundle, so an error can be thrown by another copy of the
 * same class. Match by name + shape as well, so a Phoenix hiccup never turns into a generic 500.
 */
export function isApiError(err: unknown): err is ApiError {
  if (err instanceof ApiError) return true;
  if (!(err instanceof Error) || err.name !== "ApiError") return false;
  const e = err as Partial<ApiError>;
  return typeof e.status === "number" && typeof e.code === "string";
}

function isPhoenixHttpError(err: unknown): boolean {
  return err instanceof PhoenixHttpError || (err instanceof Error && err.name === "PhoenixHttpError");
}

function isZodError(err: unknown): err is ZodError {
  return err instanceof ZodError || (err instanceof Error && err.name === "ZodError" && Array.isArray((err as ZodError).issues));
}

/** Maps thrown errors to the envelope. Unknown errors become 500 without leaking internals. */
export function toErrorResponse(err: unknown): Response {
  if (isApiError(err)) return errorResponse(err);
  if (isZodError(err)) {
    return errorResponse(
      new ApiError(400, "INVALID_INPUT", "Invalid request.", err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))),
    );
  }
  if (isPhoenixHttpError(err)) {
    return errorResponse(new ApiError(502, "UPSTREAM_UNAVAILABLE", "Phoenix is unavailable right now. Try again shortly."));
  }
  console.error("[api] unhandled error", err);
  return errorResponse(new ApiError(500, "INTERNAL", "Something went wrong."));
}

/** Wraps a route handler so every thrown error becomes a JSON envelope. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

/** Parses a JSON body; malformed JSON becomes a 400. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "Body must be valid JSON.");
  }
}

/** Best-effort client IP for rate limiting (Vercel / Cloudflare / proxies). */
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return headers.get("cf-connecting-ip") ?? headers.get("x-real-ip") ?? "unknown";
}
