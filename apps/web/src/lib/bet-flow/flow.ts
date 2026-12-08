/**
 * The wallet + bet flow as plain async steps (PLAN §5.2 F1, F2, F6; §7.3 submit path; D10).
 * No React and no globals: the API, the wallet connector, the clock and sleep are injected, so the
 * whole flow is unit-tested with a mock wallet (no real signing, no network).
 *
 *   attestation:  GET /api/attest → wallet.signMessage → POST /api/attest
 *   onboarding:   GET /api/me/balance (registered?) → POST /api/onboard → [wallet.signTransaction → POST {signedTx}] → poll
 *   bet:          POST /api/quote (with wallet) → POST /api/bets → review → check tx (§7.8) →
 *                 Phantom: signAndSendTransaction → POST /submit {signature}
 *                 others:  signTransaction → POST /submit {signedTx} (server sends + rebroadcasts)
 *                 → confirmed | pending (poll /api/me/bets ≤ 90 s) | failed | expired
 */
import type {
  AttestChallengeResponse,
  BetBuildResponse,
  BetSubmitResponse,
  MyBetView,
  OnboardResponse,
  QuoteRequestBody,
  QuoteResponse,
} from "../api-types";
import { ApiClientError } from "../api/client";
import type { WalletApi } from "../wallet/api";
import { bytesToBase58, utf8 } from "../wallet/encoding";
import { verifyTransactionForWallet, type TxInspection } from "../wallet/inspect";
import { submitModeFor, WalletRequestError } from "../wallet/standard";
import type { WalletConnector } from "../wallet/types";

export interface FlowDeps {
  readonly api: WalletApi;
  readonly connector: WalletConnector;
  /** Connected wallet address (base58). */
  readonly wallet: string;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
}

export const FLOW_TIMING = {
  /** A built tx older than this is rebuilt silently before signing (blockhash lives ~60–90 s, §5.2 F6). */
  rebuildAfterMs: 75_000,
  /** PENDING_UNKNOWN resolves within ~90 s (§4.9). */
  pendingWaitMs: 90_000,
  pollMs: 3_000,
  /** API onboarding: Phoenix co-signs and sends; the account shows up within a few slots. */
  onboardWaitMs: 40_000,
} as const;

// ---------------------------------------------------------------- attestation

/** null when this wallet already attested the current version; else the message to sign. */
export async function attestationNeeded(d: FlowDeps): Promise<AttestChallengeResponse | null> {
  const c = await d.api.attestChallenge(d.wallet);
  return c.attested ? null : c;
}

/** Signs the SIWS-style statement with the wallet and stores it (§5.2 F1). */
export async function signAttestation(d: FlowDeps, challenge: AttestChallengeResponse): Promise<void> {
  if (d.connector.canSignMessage === false) {
    throw new WalletRequestError(`${d.connector.name} can't sign messages, which the eligibility check needs. Try Solflare or Phantom`, null);
  }
  const signature = await d.connector.signMessage(utf8(challenge.message));
  await d.api.attest({ wallet: d.wallet, message: challenge.message, signature: bytesToBase58(signature) });
}

// ----------------------------------------------------------------- onboarding

/** true / false from GET /api/me/balance; null when Phoenix can't be reached (the build decides). */
export async function isRegistered(d: FlowDeps): Promise<boolean | null> {
  try {
    const b = await d.api.balance(d.wallet);
    return b.stale && !b.registered ? null : b.registered;
  } catch {
    return null;
  }
}

/** Flight onboarding finishes server-side; API onboarding returns a tx for the wallet to sign. */
export async function startOnboarding(d: FlowDeps): Promise<OnboardResponse> {
  return d.api.onboard({ wallet: d.wallet });
}

/**
 * API onboarding step 2: the wallet signs the register tx (Phoenix's onboarder is the only other
 * signer), the server relays it to Phoenix, then we wait for the account to appear.
 */
export async function signOnboarding(d: FlowDeps, txBase64: string, onSigned: () => void = () => undefined): Promise<{ signature: string | null; registered: boolean }> {
  verifyTransactionForWallet(txBase64, d.wallet, { extraSigners: { count: 1 } });
  const signedTx = await d.connector.signTransaction(txBase64);
  onSigned();
  const res = await d.api.onboard({ wallet: d.wallet, signedTx });
  const registered = res.status === "registered" || (await waitRegistered(d));
  return { signature: res.signature ?? null, registered };
}

export async function waitRegistered(d: FlowDeps, budgetMs: number = FLOW_TIMING.onboardWaitMs): Promise<boolean> {
  const until = d.now() + budgetMs;
  while (d.now() < until) {
    if ((await isRegistered(d)) === true) return true;
    await d.sleep(FLOW_TIMING.pollMs);
  }
  return (await isRegistered(d)) === true;
}

// ------------------------------------------------------------------- the bet

/** A fresh server quote for this wallet (enables canary mode for operator wallets, D13). */
export async function freshQuote(d: FlowDeps, req: Omit<QuoteRequestBody, "wallet">): Promise<QuoteResponse & { quoteId: string }> {
  const q = await d.api.quote({ ...req, wallet: d.wallet });
  if (!q.quoteId || !q.bettable) {
    const block = q.guards.issues.find((i) => i.severity === "block" && !i.bypassed);
    throw new ApiClientError(422, "NOT_BETTABLE", block?.message ?? "This bet can't be placed right now.");
  }
  return q as QuoteResponse & { quoteId: string };
}

export interface BuiltBet {
  readonly build: BetBuildResponse;
  readonly inspection: TxInspection;
  readonly builtAt: number;
}

/**
 * The memo this bet's tx must carry. Derived from the bet id ourselves rather than read from the
 * server's own `describe.tx.memo`, so the check binds the bytes to THIS bet (PLAN §7.3 step 6).
 */
export const betMemoFor = (betId: string): string => `before:v1:${betId}`;

/** POST /api/bets, then the §7.8 client check: allow-listed programs, our memo, wallet = sole signer. */
export async function buildBet(d: FlowDeps, quoteId: string): Promise<BuiltBet> {
  const build = await d.api.buildBet({ quoteId, wallet: d.wallet });
  const inspection = verifyTransactionForWallet(build.tx, d.wallet, { memo: betMemoFor(build.betId) });
  return { build, inspection, builtAt: d.now() };
}

export function isStale(b: BuiltBet, now: number): boolean {
  return now - b.builtAt > FLOW_TIMING.rebuildAfterMs;
}

export type SubmitPhase = "signing" | "sending";

/**
 * Asks the wallet to sign (D10), then posts the result. `onPhase("sending")` fires once the
 * wallet has returned, so the UI can switch from "waiting for signature" to "sending".
 */
export async function signAndSubmit(d: FlowDeps, b: BuiltBet, onPhase: (p: SubmitPhase) => void = () => undefined): Promise<BetSubmitResponse> {
  // Re-check right before signing: the bytes we hand over are the bytes we checked.
  verifyTransactionForWallet(b.build.tx, d.wallet, { memo: betMemoFor(b.build.betId) });
  onPhase("signing");
  if (submitModeFor(d.connector) === "signature" && d.connector.signAndSendTransaction) {
    const signature = await d.connector.signAndSendTransaction(b.build.tx);
    onPhase("sending");
    return d.api.submitBet(b.build.betId, { signature });
  }
  const signedTx = await d.connector.signTransaction(b.build.tx);
  onPhase("sending");
  return d.api.submitBet(b.build.betId, { signedTx });
}

const PRE_OPEN = new Set(["QUOTED", "PENDING", "PENDING_UNKNOWN"]);

/**
 * "Checking your bet…" (§4.9 PENDING_UNKNOWN): poll GET /api/me/bets (reconciles on read by
 * signature and memo) until the bet leaves the pending states or the window closes.
 */
export async function waitForBet(d: FlowDeps, betId: string, budgetMs: number = FLOW_TIMING.pendingWaitMs): Promise<MyBetView | null> {
  const until = d.now() + budgetMs;
  let last: MyBetView | null = null;
  while (d.now() < until) {
    await d.sleep(FLOW_TIMING.pollMs);
    try {
      const res = await d.api.myBets(d.wallet);
      last = res.bets.find((b) => b.id === betId) ?? last;
      if (last && !PRE_OPEN.has(last.status)) return last;
    } catch {
      /* keep waiting: reconcile also runs from the cron */
    }
  }
  return last;
}

/** A bet that is (or will be) live: OPEN and every watchdog / settled state after it. */
export function isPlaced(status: string): boolean {
  return !PRE_OPEN.has(status) && status !== "FAILED_OPEN";
}
