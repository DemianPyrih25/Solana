/**
 * Every failure in the wallet + bet flow, as words a bettor understands (PLAN §5.2 F1, F5, F6,
 * §4.10). Server errors already carry human messages; this picks the title, the recovery action
 * and the help links (Swap SOL → USDC, My bets, /proof). The sheet adds the support link to every
 * error card (lib/support, PLAN §5.4). Vocabulary per §5.3.
 */
import { ApiClientError } from "../api/client";
import { errorDetails } from "../wallet/api";
import { UnsafeTransactionError } from "../wallet/inspect";
import { WalletRequestError } from "../wallet/standard";

export type FlowErrorKind =
  | "rejected"
  | "wallet_busy"
  | "wallet"
  | "unsafe_tx"
  | "quote_expired"
  | "quote_changed"
  | "not_bettable"
  | "needs_funding"
  | "needs_onboarding"
  | "attestation_required"
  | "geo_blocked"
  | "bet_exists"
  | "account"
  | "network_busy"
  | "failed"
  | "not_configured"
  | "unavailable"
  | "unknown";

/** What the primary button on the error card does. */
export type Recovery = "requote" | "retry" | "close" | "onboard" | "attest";

export interface HelpLink {
  readonly label: string;
  readonly href: string;
}

export interface FlowError {
  readonly kind: FlowErrorKind;
  readonly title: string;
  readonly message: string;
  readonly recovery: Recovery;
  readonly links: readonly HelpLink[];
  /** True when nothing left the wallet (shown as a reassurance line). */
  readonly nothingCharged: boolean;
  readonly code?: string;
  readonly details?: Record<string, unknown>;
}

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL_MINT = "So11111111111111111111111111111111111111112";
/** F5 funding helper: Jupiter swap, SOL → USDC (mainnet). */
export const SWAP_SOL_USDC_URL = `https://jup.ag/swap?sell=${SOL_MINT}&buy=${USDC_MINT}`;
export const GET_USDC_URL = "https://solana.com/learn/what-is-a-wallet#how-to-fund-a-wallet";

const funding: HelpLink[] = [
  { label: "Swap SOL → USDC", href: SWAP_SOL_USDC_URL },
  { label: "How to get USDC", href: GET_USDC_URL },
];

function make(kind: FlowErrorKind, title: string, message: string, recovery: Recovery, o: Partial<Omit<FlowError, "kind" | "title" | "message" | "recovery">> = {}): FlowError {
  return { kind, title, message, recovery, links: o.links ?? [], nothingCharged: o.nothingCharged ?? true, ...(o.code ? { code: o.code } : {}), ...(o.details ? { details: o.details } : {}) };
}

/** Wallet-side rejection: EIP-1193 4001, or the words wallets use. */
export function isUserRejection(err: unknown): boolean {
  const code = err instanceof WalletRequestError ? err.code : (err as { code?: unknown } | null)?.code;
  if (code === 4001) return true;
  const msg = String((err as { message?: unknown } | null)?.message ?? err ?? "");
  return /reject|denied|declin|cancel|closed|user abort/i.test(msg);
}

export function toFlowError(err: unknown, stage: "attest" | "onboard" | "build" | "sign" | "submit" = "build"): FlowError {
  if (err instanceof UnsafeTransactionError) {
    return make("unsafe_tx", "We stopped this transaction", `${err.message} Nothing was signed.`, "close");
  }
  // Anything thrown while the wallet is in charge (sign a message, the register tx or the bet) that
  // isn't one of our API errors came from the wallet.
  const walletStage = stage === "sign" || stage === "attest" || stage === "onboard";
  if (err instanceof WalletRequestError || (!(err instanceof ApiClientError) && (walletStage || isUserRejection(err)))) {
    const code = err instanceof WalletRequestError ? err.code : null;
    if (code === -32002) return make("wallet_busy", "Your wallet is busy", "Close the open wallet window, then try again.", "retry");
    if (isUserRejection(err)) {
      const what = stage === "attest" ? "Nothing was signed." : stage === "onboard" ? "Your balance was not set up. Nothing was charged." : "No bet placed. Nothing was charged.";
      return make("rejected", "You declined in your wallet", what, "retry");
    }
    const m = (err as Error)?.message ?? "";
    return make("wallet", "Your wallet couldn't do that", m ? `${m}.`.replace(/\.\.$/, ".") : "Try again, or use another wallet.", "retry");
  }
  if (!(err instanceof ApiClientError)) {
    return make("unknown", "Something went wrong", "Nothing was charged. Try again.", "retry");
  }
  const msg = err.message;
  const details = errorDetails(err);
  const base = { code: err.code, ...(details ? { details } : {}) };
  switch (err.code) {
    case "QUOTE_EXPIRED":
      return make("quote_expired", "Prices moved on", "This quote expired. We'll fetch a fresh one.", "requote", base);
    case "QUOTE_CHANGED":
      return make("quote_changed", "The numbers changed", msg, "requote", base);
    case "NOT_BETTABLE":
    case "LEVELS_CROSSED":
      return make("not_bettable", "This bet can't be placed right now", msg, "close", base);
    case "UNSAFE_BET":
      return make("not_bettable", "Can't place this bet safely right now", "The order book moved too much to keep your stop ahead of the safety limit. Try again in a moment or widen your prices.", "requote", base);
    case "NEEDS_FUNDING":
      return make("needs_funding", "Not enough USDC", fundingMessage(msg, details), "requote", { ...base, links: funding });
    case "NEEDS_ONBOARDING":
      return make("needs_onboarding", "Set up your Before balance", msg, "onboard", base);
    case "ATTESTATION_REQUIRED":
      return make("attestation_required", "Confirm you're eligible", msg, "attest", base);
    case "FORBIDDEN_REGION":
      return make("geo_blocked", "Not available in your region", `${msg} You can still price bets and place simulated ones.`, "close", { ...base, links: [{ label: "See real bets on /proof", href: "/proof" }] });
    case "BET_EXISTS":
    case "POSITION_EXISTS":
      return make("bet_exists", "You already have a bet on this coin", msg, "close", { ...base, links: [{ label: "My bets", href: "/bets" }] });
    case "NOT_WHITELISTED":
    case "ACCOUNT_INACTIVE":
      return make("account", "Your Phoenix account can't take bets yet", msg, "close", base);
    case "SIMULATION_FAILED":
      if (/fit in one Solana transaction/i.test(msg)) return make("failed", "This bet doesn't fit in one transaction", msg, "requote", base);
      return make("failed", "This bet would fail right now", msg, "requote", base);
    case "TX_REJECTED":
      return make("failed", "Phoenix refused this order", msg, "requote", base);
    case "TX_MISMATCH":
    case "BAD_SIGNATURE":
      return make("failed", "That signature didn't match", `${msg} Nothing was charged.`, "retry", base);
    case "INVALID_STATE":
    case "CONFLICT":
      return make("failed", "This bet changed", msg, "requote", base);
    case "NOT_CONFIGURED":
    case "REAL_BETS_DISABLED":
      return make("not_configured", "Real bets aren't switched on yet", msg, "close", base);
    case "ONBOARD_PENDING":
      return make("unavailable", "Almost ready", msg, "retry", base);
    case "RATE_LIMITED":
      return make("unavailable", "Too many tries", "Wait a few seconds, then try again.", "retry", base);
    case "NETWORK":
    case "UPSTREAM_UNAVAILABLE":
      return make("unavailable", "Can't reach Phoenix right now", msg, "retry", base);
    default:
      return make("unknown", "Something went wrong", msg || "Nothing was charged. Try again.", "retry", base);
  }
}

/** "What you need: $X USDC + ~Y SOL" (§5.2 F5) when the server tells us the deposit. */
function fundingMessage(msg: string, details: Record<string, unknown> | undefined): string {
  const dep = details?.["depositUsd"];
  if (typeof dep === "number" && dep > 0) return `${msg} You need ${dep.toFixed(2)} USDC more in your wallet, plus a little SOL for network costs.`;
  return `${msg} Add USDC to your wallet (and keep a little SOL for network costs), then try again.`;
}

/** Submit outcomes that are not a success, from POST /api/bets/:id/submit. */
export function submitOutcomeError(outcome: "failed" | "expired", message: string): FlowError {
  if (outcome === "expired") return make("network_busy", "Network busy", message || "The transaction expired before it landed. Nothing was charged. Try again.", "requote");
  return make("failed", "Not placed", message || "The transaction failed on chain. Nothing was charged beyond the network fee.", "requote", { nothingCharged: false });
}
