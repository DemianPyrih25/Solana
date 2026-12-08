/**
 * Typed calls for the wallet + bet flow (PLAN §7.4): attestation, onboarding, balance, bet build,
 * submit and the bet poll. Server shapes come from ../api-types.ts; errors surface as
 * {@link ApiClientError} (same envelope as the rest of the client). Never mocked: these routes
 * move real money, so a missing server is an error, not a fake success.
 */
import type {
  AttestChallengeResponse,
  AttestResponse,
  BalanceResponse,
  BetBuildResponse,
  BetSubmitRequestBody,
  BetSubmitResponse,
  MyBetsServerResponse,
  OnboardResponse,
  QuoteRequestBody,
  QuoteResponse,
} from "../api-types";
import { ApiClientError } from "../api/client";

export type Fetch = typeof fetch;

async function call<T>(f: Fetch, path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await f(path, {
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
    const e = (body as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    const err = new ApiClientError(res.status, e?.code ?? `HTTP_${res.status}`, e?.message ?? res.statusText ?? "Request failed");
    (err as ApiClientError & { details?: unknown }).details = e?.details;
    throw err;
  }
  return body as T;
}

/** `details` from the error envelope (e.g. the fresh quote on QUOTE_CHANGED). */
export function errorDetails(err: unknown): Record<string, unknown> | undefined {
  const d = (err as { details?: unknown } | null)?.details;
  return d && typeof d === "object" && !Array.isArray(d) ? (d as Record<string, unknown>) : undefined;
}

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const q = (wallet: string) => `wallet=${encodeURIComponent(wallet)}`;

export interface WalletApi {
  quote(body: QuoteRequestBody): Promise<QuoteResponse>;
  attestChallenge(wallet: string): Promise<AttestChallengeResponse>;
  attest(body: { wallet: string; message: string; signature: string }): Promise<AttestResponse>;
  onboard(body: { wallet: string; signedTx?: string }): Promise<OnboardResponse>;
  balance(wallet: string, signal?: AbortSignal): Promise<BalanceResponse>;
  buildBet(body: { quoteId: string; wallet: string }): Promise<BetBuildResponse>;
  submitBet(betId: string, body: BetSubmitRequestBody): Promise<BetSubmitResponse>;
  myBets(wallet: string): Promise<MyBetsServerResponse>;
}

export function createWalletApi(f: Fetch = (...a) => fetch(...a)): WalletApi {
  return {
    quote: (body) => call(f, "/api/quote", post(body)),
    attestChallenge: (wallet) => call(f, `/api/attest?${q(wallet)}`, { cache: "no-store" }),
    attest: (body) => call(f, "/api/attest", post(body)),
    onboard: (body) => call(f, "/api/onboard", post(body)),
    balance: (wallet, signal) => call(f, `/api/me/balance?${q(wallet)}`, { cache: "no-store", ...(signal ? { signal } : {}) }),
    buildBet: (body) => call(f, "/api/bets", post(body)),
    submitBet: (betId, body) => call(f, `/api/bets/${encodeURIComponent(betId)}/submit`, post(body)),
    myBets: (wallet) => call(f, `/api/me/bets?${q(wallet)}`, { cache: "no-store" }),
  };
}

export const walletApi = createWalletApi();
