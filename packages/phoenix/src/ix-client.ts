/**
 * Phoenix instruction-BUILDER routes (PLAN §4.6, §5.2 F2, §7.3). Every call returns UNSIGNED
 * instructions (or, for `sendRegisterIxs`, relays a transaction the user already signed).
 * Nothing here signs, holds keys or moves funds.
 *
 * Request bodies come from ./orders.ts (`buildBracketOpenRequest`, …). Responses are checked
 * for shape before use: a malformed instruction list throws {@link PhoenixIxResponseError}.
 */
import { createHttpClient, type FetchLike, type HttpClient, type HttpOptions } from "./http";
import { PHOENIX_API_BASE } from "./client";
import {
  PHOENIX_IX_ROUTES,
  type CancelConditionalOrderRequest,
  type ConditionalTriggerRequest,
  type PlaceIsolatedMarketOrderRequest,
} from "./orders";

/** OpenAPI `ApiAccountMeta`. */
export interface ApiAccountMeta {
  pubkey: string;
  isSigner: boolean;
  isWritable: boolean;
}

/** OpenAPI `ApiInstructionResponse`: one Solana instruction as JSON. */
export interface ApiInstruction {
  programId: string;
  keys: ApiAccountMeta[];
  data: number[];
}

/** OpenAPI `PlaceIsolatedMarketOrderEnhancedResponse`. */
export interface PlaceIsolatedMarketOrderEnhancedResponse {
  instructions: ApiInstruction[];
  /** Phoenix's estimate; probably at the expected fill, not the worst one (UNVERIFIED, §4.4 check 2). */
  estimatedLiquidationPriceUsd?: number | null;
}

/** OpenAPI `PlacePositionConditionalOrderRequest` (path B bracket, §7.3 step 5). */
export interface PlacePositionConditionalOrderRequest {
  authority: string;
  traderPdaIndex: number;
  symbol: string;
  traderSubaccountIndex?: number | null;
  isIsolated?: boolean;
  greaterTrigger?: ConditionalTriggerRequest | null;
  lessTrigger?: ConditionalTriggerRequest | null;
  sizePercent?: number | null;
  numBaseLots?: number | null;
  feePayer?: string | null;
  positionAuthority?: string | null;
  flightBuilderAuthority?: string | null;
  flightFeeCollectorTrader?: string | null;
}

/** OpenAPI `BuildRegisterIxsRequest`. */
export interface BuildRegisterIxsRequest {
  traderAuthority: string;
  txFeePayer: string;
  maxPositions?: number | null;
}

/** OpenAPI `BuildRegisterIxsResponse`. */
export interface BuildRegisterIxsResponse {
  instructions: ApiInstruction[];
  traderPda: string;
  /** Phoenix's onboarding key: a SECOND required signer, added by Phoenix in send-register-ixs. */
  traderOnboarder: string;
  txFeePayer: string;
  maxPositions: number;
  includeRegisterTrader: boolean;
}

/** OpenAPI `SendRegisterIxsRequest`. `transaction` is base64 wire bytes signed by the user. */
export interface SendRegisterIxsRequest {
  transaction: string;
  traderAuthority: string;
  txFeePayer: string;
  maxPositions?: number | null;
  traderPdaIndex?: number | null;
  traderSubaccountIndex?: number | null;
}

/** OpenAPI `SendRegisterIxsResponse`. */
export interface SendRegisterIxsResponse {
  signature: string;
  traderPda: string;
  traderOnboarder: string;
  txFeePayer: string;
  maxPositions: number;
  includeRegisterTrader: boolean;
}

export const PHOENIX_EXCHANGE_ROUTES = {
  buildRegisterIxs: "/v1/exchange/build-register-ixs",
  sendRegisterIxs: "/v1/exchange/send-register-ixs",
} as const;

export class PhoenixIxResponseError extends Error {
  override readonly name = "PhoenixIxResponseError";
  constructor(
    message: string,
    readonly route: string,
    readonly body: unknown,
  ) {
    super(message);
  }
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function checkInstruction(ix: unknown, route: string, i: number): ApiInstruction {
  const bad = (why: string) => new PhoenixIxResponseError(`${route}: instruction ${i} ${why}`, route, ix);
  if (typeof ix !== "object" || ix === null) throw bad("is not an object");
  const { programId, keys, data } = ix as Record<string, unknown>;
  if (typeof programId !== "string" || !BASE58.test(programId)) throw bad("has no valid programId");
  if (!Array.isArray(keys)) throw bad("has no keys");
  for (const k of keys as unknown[]) {
    const m = k as Record<string, unknown> | null;
    if (!m || typeof m.pubkey !== "string" || !BASE58.test(m.pubkey) || typeof m.isSigner !== "boolean" || typeof m.isWritable !== "boolean") {
      throw bad("has a malformed account meta");
    }
  }
  if (!Array.isArray(data) || !(data as unknown[]).every((b) => Number.isInteger(b) && (b as number) >= 0 && (b as number) <= 255)) {
    throw bad("has data that is not a byte array");
  }
  return ix as ApiInstruction;
}

function checkInstructions(list: unknown, route: string): ApiInstruction[] {
  if (!Array.isArray(list)) throw new PhoenixIxResponseError(`${route}: expected an instruction array`, route, list);
  if (list.length === 0) throw new PhoenixIxResponseError(`${route}: builder returned no instructions`, route, list);
  return list.map((ix, i) => checkInstruction(ix, route, i));
}

/** Drop null/undefined fields: Phoenix's request schemas treat "absent" and "null" alike, absent is smaller. */
export function compactBody<T extends object>(body: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (v === null || v === undefined) continue;
    out[k] = typeof v === "object" && !Array.isArray(v) ? compactBody(v as object) : v;
  }
  return out as T;
}

export interface PhoenixIxClientOptions extends Partial<Omit<HttpOptions, "baseUrl" | "fetch">> {
  baseUrl?: string;
  fetch?: FetchLike;
}

export interface PhoenixIxClient {
  readonly baseUrl: string;
  /** Path A: [child register/sync/realloc, collateral transfer, market order, bracket], Flight-wrapped. */
  placeIsolatedMarketOrderEnhanced(body: PlaceIsolatedMarketOrderRequest, signal?: AbortSignal): Promise<PlaceIsolatedMarketOrderEnhancedResponse>;
  /** Cash-out close (reduce-only). Server-built isolated routes append the child→parent sweep. */
  placeIsolatedMarketOrder(body: PlaceIsolatedMarketOrderRequest, signal?: AbortSignal): Promise<ApiInstruction[]>;
  cancelConditionalOrder(body: CancelConditionalOrderRequest, signal?: AbortSignal): Promise<ApiInstruction[]>;
  placePositionConditionalOrder(body: PlacePositionConditionalOrderRequest, signal?: AbortSignal): Promise<ApiInstruction[]>;
  buildRegisterIxs(body: BuildRegisterIxsRequest, signal?: AbortSignal): Promise<BuildRegisterIxsResponse>;
  /** Relays a user-signed onboarding tx; Phoenix co-signs as onboarder and sends. Never retried. */
  sendRegisterIxs(body: SendRegisterIxsRequest, signal?: AbortSignal): Promise<SendRegisterIxsResponse>;
}

export function createPhoenixIxClient(options: PhoenixIxClientOptions = {}): PhoenixIxClient {
  const { baseUrl = PHOENIX_API_BASE, ...rest } = options;
  const http: HttpClient = createHttpClient({ timeoutMs: 15_000, ...rest, baseUrl });
  const path = (route: string) => route.replace(/^\//, "");
  const post = <T>(route: string, body: object, signal?: AbortSignal, retry = true) =>
    http.postJson<T>(path(route), compactBody(body), { ...(signal ? { signal } : {}), retry });

  return {
    baseUrl,
    async placeIsolatedMarketOrderEnhanced(body, signal) {
      const route = PHOENIX_IX_ROUTES.placeIsolatedMarketOrderEnhanced;
      const res = await post<PlaceIsolatedMarketOrderEnhancedResponse>(route, body, signal);
      if (typeof res !== "object" || res === null) throw new PhoenixIxResponseError(`${route}: expected an object`, route, res);
      const est = res.estimatedLiquidationPriceUsd;
      if (est !== undefined && est !== null && !Number.isFinite(est)) {
        throw new PhoenixIxResponseError(`${route}: estimatedLiquidationPriceUsd is not a number`, route, res);
      }
      return { instructions: checkInstructions(res.instructions, route), estimatedLiquidationPriceUsd: est ?? null };
    },
    async placeIsolatedMarketOrder(body, signal) {
      const route = PHOENIX_IX_ROUTES.placeIsolatedMarketOrder;
      return checkInstructions(await post<unknown>(route, body, signal), route);
    },
    async cancelConditionalOrder(body, signal) {
      const route = PHOENIX_IX_ROUTES.cancelConditionalOrder;
      return checkInstructions(await post<unknown>(route, body, signal), route);
    },
    async placePositionConditionalOrder(body, signal) {
      const route = PHOENIX_IX_ROUTES.placePositionConditionalOrder;
      return checkInstructions(await post<unknown>(route, body, signal), route);
    },
    async buildRegisterIxs(body, signal) {
      const route = PHOENIX_EXCHANGE_ROUTES.buildRegisterIxs;
      const res = await post<BuildRegisterIxsResponse>(route, body, signal);
      if (typeof res?.traderOnboarder !== "string" || !BASE58.test(res.traderOnboarder)) {
        throw new PhoenixIxResponseError(`${route}: missing traderOnboarder`, route, res);
      }
      return { ...res, instructions: checkInstructions(res.instructions, route) };
    },
    async sendRegisterIxs(body, signal) {
      const route = PHOENIX_EXCHANGE_ROUTES.sendRegisterIxs;
      const res = await post<SendRegisterIxsResponse>(route, body, signal, false);
      if (typeof res?.signature !== "string") throw new PhoenixIxResponseError(`${route}: missing signature`, route, res);
      return res;
    },
  };
}
