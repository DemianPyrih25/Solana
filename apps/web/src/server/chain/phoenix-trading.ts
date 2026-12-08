/**
 * Phoenix access for the bet lifecycle (PLAN §4.9, §5.2 F2, §7.3): per-wallet reads (positions,
 * trader state, trader view, invite check, order book) and the REST transaction BUILDERS
 * (`/v1/ix/*`, `/v1/exchange/build-register-ixs`). Builders return unsigned instructions for the
 * USER's wallet; nothing here signs. Request bodies come from @before/phoenix (`buildBracketOpenRequest`,
 * `buildCancelConditionalOrderRequest`, `buildReduceOnlyCloseRequest`).
 *
 * Deposit instructions (§7.3 step 4) come from Rise 0.13.0 (`client.ixs.buildDepositIxs`), loaded
 * lazily so routes that never deposit do not pay its ~1 s import.
 */
import {
  createPhoenixClient,
  type CancelConditionalOrderRequest,
  type OrderbookView,
  type PhoenixClient,
  type PlaceIsolatedMarketOrderRequest,
  type PositionStatus,
  type PositionSummary,
  type TraderStateSnapshotResponse,
} from "@before/phoenix";
import type { Instruction } from "@solana/kit";
import type { ApiInstruction } from "./tx";

export interface BuildRegisterIxsResponse {
  instructions: ApiInstruction[];
  traderPda: string;
  traderOnboarder: string;
  txFeePayer: string;
  maxPositions: number;
  includeRegisterTrader: boolean;
}

export interface TraderViewSummary {
  /** `uninitialized` when the wallet has no Phoenix account (PLAN §5.2 F2). */
  state: string;
  registered: boolean;
}

export interface PhoenixTrading {
  positions(wallet: string, q?: { symbol?: string; status?: PositionStatus }): Promise<PositionSummary[]>;
  traderState(wallet: string): Promise<TraderStateSnapshotResponse>;
  traderView(wallet: string): Promise<TraderViewSummary>;
  inviteCheck(wallet: string): Promise<{ whitelisted: boolean }>;
  orderbook(symbol: string): Promise<OrderbookView>;
  placeIsolatedMarketOrderEnhanced(
    body: PlaceIsolatedMarketOrderRequest,
  ): Promise<{ instructions: ApiInstruction[]; estimatedLiquidationPriceUsd: number | null }>;
  placeIsolatedMarketOrder(body: PlaceIsolatedMarketOrderRequest): Promise<ApiInstruction[]>;
  cancelConditionalOrder(body: CancelConditionalOrderRequest): Promise<ApiInstruction[]>;
  buildRegisterIxs(req: { traderAuthority: string; txFeePayer: string }): Promise<BuildRegisterIxsResponse>;
  /** Phoenix validates the user-signed register tx, co-signs as onboarder, simulates and submits it. */
  sendRegisterIxs(req: { transaction: string; traderAuthority: string; txFeePayer: string }): Promise<{ signature: string }>;
}

/** Builds `[ATA create?, Ember wrap, DepositFunds]` into the cross account (Rise `buildDepositIxs`). */
export interface DepositBuilder {
  buildDeposit(authority: string, amountNative: bigint): Promise<Instruction[]>;
}

/** A Phoenix builder or view refused the request (4xx) or failed (5xx / network). */
export class PhoenixBuildError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    message: string,
  ) {
    super(message);
    this.name = "PhoenixBuildError";
  }
  /** 4xx: Phoenix understood and refused (e.g. "Insufficient transferable funds"). */
  get refused(): boolean {
    return this.status >= 400 && this.status < 500;
  }
}

export type SideStyle = "buysell" | "bidask";

/** Drops null/undefined fields and maps "buy"/"sell" to the configured spelling (Phase 0 T2). */
export function toWireBody<T extends object>(body: T, style: SideStyle): Record<string, unknown> {
  const side = (s: unknown) => (style === "bidask" ? (s === "buy" ? "bid" : s === "sell" ? "ask" : s) : s);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (v === null || v === undefined) continue;
    if (k === "side") out[k] = side(v);
    else if ((k === "greaterTrigger" || k === "lessTrigger") && typeof v === "object") {
      const leg: Record<string, unknown> = {};
      for (const [lk, lv] of Object.entries(v as Record<string, unknown>)) if (lv !== null && lv !== undefined) leg[lk] = lk === "side" ? side(lv) : lv;
      out[k] = leg;
    } else out[k] = v;
  }
  return out;
}

export interface HttpTradingOptions {
  baseUrl: string;
  sideStyle?: SideStyle;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function createHttpPhoenixTrading(o: HttpTradingOptions): PhoenixTrading {
  const base = o.baseUrl.replace(/\/+$/, "");
  const doFetch = o.fetch ?? fetch;
  const timeoutMs = o.timeoutMs ?? 10_000;
  const style = o.sideStyle ?? "buysell";
  const client: PhoenixClient = createPhoenixClient({ baseUrl: base, cache: false, ...(o.fetch ? { fetch: o.fetch } : {}) });
  const enc = encodeURIComponent;

  async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; data: T | null }> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new PhoenixBuildError(0, path, `Phoenix request failed: ${(err as Error).message}`);
    }
    const text = await res.text();
    if (!res.ok) {
      let msg = text.slice(0, 300);
      try {
        const j = JSON.parse(text) as { error?: unknown; message?: unknown };
        msg = String(j.error ?? j.message ?? msg);
      } catch {
        /* plain-text error */
      }
      if (method === "GET" && res.status === 404) return { status: 404, data: null };
      throw new PhoenixBuildError(res.status, path, msg || `Phoenix ${method} ${path} returned ${res.status}`);
    }
    return { status: res.status, data: text ? (JSON.parse(text) as T) : null };
  }

  const post = async <T>(path: string, body: unknown): Promise<T> => {
    const r = await request<T>("POST", path, body);
    if (r.data === null) throw new PhoenixBuildError(r.status, path, "Phoenix returned an empty body");
    return r.data;
  };

  return {
    positions: (wallet, q = {}) =>
      client.getAllPositions(wallet, {
        traderPdaIndex: 0,
        ...(q.symbol ? { marketSymbol: q.symbol } : {}),
        ...(q.status ? { status: q.status } : {}),
      }),
    traderState: (wallet) => client.getTraderState(wallet, { traderPdaIndex: 0 }),
    async traderView(wallet) {
      const r = await request<{ state?: string }>("GET", `/v1/view/trader/${enc(wallet)}`);
      const state = r.data?.state ?? "uninitialized";
      return { state, registered: state !== "uninitialized" };
    },
    async inviteCheck(wallet) {
      const r = await request<{ whitelisted?: boolean }>("GET", `/v1/invite/check/${enc(wallet)}`);
      return { whitelisted: r.data?.whitelisted === true };
    },
    orderbook: (symbol) => client.getOrderbook(symbol),
    async placeIsolatedMarketOrderEnhanced(body) {
      const r = await post<{ instructions: ApiInstruction[]; estimatedLiquidationPriceUsd?: number | null }>(
        "/v1/ix/place-isolated-market-order-enhanced",
        toWireBody(body, style),
      );
      return { instructions: r.instructions, estimatedLiquidationPriceUsd: r.estimatedLiquidationPriceUsd ?? null };
    },
    placeIsolatedMarketOrder: (body) => post<ApiInstruction[]>("/v1/ix/place-isolated-market-order", toWireBody(body, style)),
    cancelConditionalOrder: (body) => post<ApiInstruction[]>("/v1/ix/cancel-conditional-order", toWireBody(body, style)),
    buildRegisterIxs: (req) => post<BuildRegisterIxsResponse>("/v1/exchange/build-register-ixs", req),
    sendRegisterIxs: (req) => post<{ signature: string }>("/v1/exchange/send-register-ixs", req),
  };
}

/** Rise-backed deposit builder (lazy import; Rise is pinned at exactly 0.13.0). */
export function createRiseDepositBuilder(o: { apiUrl: string; rpcUrl: string }): DepositBuilder {
  type RiseModule = typeof import("@ellipsis-labs/rise");
  let clientP: Promise<ReturnType<RiseModule["createPhoenixClient"]>> | undefined;
  const load = () =>
    (clientP ??= import("@ellipsis-labs/rise").then((rise) =>
      rise.createPhoenixClient({ apiUrl: o.apiUrl, rpcUrl: o.rpcUrl, ws: false, exchangeMetadata: { stream: false } }),
    ));
  return {
    async buildDeposit(authority, amountNative) {
      const rise = await load();
      type DepositInput = Parameters<typeof rise.ixs.buildDepositIxs>[0];
      const res = await rise.ixs.buildDepositIxs({
        authority: authority as DepositInput["authority"],
        amount: amountNative,
        feePayer: authority as DepositInput["authority"],
        traderPdaIndex: 0,
        traderSubaccountIndex: 0,
      });
      return [...res.instructions];
    },
  };
}
