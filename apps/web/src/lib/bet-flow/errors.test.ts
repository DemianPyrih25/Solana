import { describe as suite, expect, it } from "vitest";
import { ApiClientError } from "../api/client";
import { UnsafeTransactionError } from "../wallet/inspect";
import { WalletRequestError } from "../wallet/standard";
import { bothOutcomes, shareText, txSteps } from "./copy";
import { isUserRejection, submitOutcomeError, SWAP_SOL_USDC_URL, toFlowError } from "./errors";
import { describe } from "./test-helpers";

const api = (code: string, message = "Server says so.", details?: unknown) => Object.assign(new ApiClientError(400, code, message), details ? { details } : {});

/** §5.3: the main flow never uses perp words. */
const FORBIDDEN = /\b(leverage|long|short|margin|liquidat\w*|perp\w*|pnl)\b/i;

suite("flow errors", () => {
  it("recognises wallet rejections", () => {
    expect(isUserRejection(new WalletRequestError("x", 4001))).toBe(true);
    expect(isUserRejection(new Error("User rejected the request."))).toBe(true);
    expect(isUserRejection(new Error("Transaction declined"))).toBe(true);
    expect(isUserRejection(new Error("boom"))).toBe(false);
  });

  it("maps every wallet failure to words", () => {
    expect(toFlowError(new WalletRequestError("User rejected", 4001), "sign").message).toBe("No bet placed. Nothing was charged.");
    expect(toFlowError(new WalletRequestError("busy", -32002), "sign").message).toBe("Close the open wallet window, then try again.");
    expect(toFlowError(new UnsafeTransactionError("This transaction was built for another wallet."), "sign").message).toMatch(/Nothing was signed/);
  });

  it("maps every server code we can get from the bet routes", () => {
    const codes = [
      "QUOTE_EXPIRED",
      "QUOTE_CHANGED",
      "NOT_BETTABLE",
      "UNSAFE_BET",
      "NEEDS_FUNDING",
      "NEEDS_ONBOARDING",
      "ATTESTATION_REQUIRED",
      "FORBIDDEN_REGION",
      "BET_EXISTS",
      "POSITION_EXISTS",
      "NOT_WHITELISTED",
      "ACCOUNT_INACTIVE",
      "SIMULATION_FAILED",
      "TX_REJECTED",
      "TX_MISMATCH",
      "BAD_SIGNATURE",
      "INVALID_STATE",
      "CONFLICT",
      "NOT_CONFIGURED",
      "REAL_BETS_DISABLED",
      "RATE_LIMITED",
      "UPSTREAM_UNAVAILABLE",
      "NETWORK",
      "INTERNAL",
    ];
    for (const code of codes) {
      const e = toFlowError(api(code), "build");
      expect(e.title.length, code).toBeGreaterThan(3);
      expect(e.message.length, code).toBeGreaterThan(3);
      expect(e.title, code).not.toMatch(FORBIDDEN);
    }
  });

  it("insufficient USDC: links the Jupiter SOL → USDC swap and says how much", () => {
    const e = toFlowError(api("NEEDS_FUNDING", "Not enough USDC for this stake.", { depositUsd: 4.5 }));
    expect(e.links[0]).toEqual({ label: "Swap SOL → USDC", href: SWAP_SOL_USDC_URL });
    expect(SWAP_SOL_USDC_URL).toContain("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    expect(e.message).toMatch(/4\.50 USDC more/);
  });

  it("submit outcomes", () => {
    expect(submitOutcomeError("expired", "").title).toBe("Network busy");
    expect(submitOutcomeError("failed", "").nothingCharged).toBe(false);
  });
});

suite("review copy (from the describe helper)", () => {
  const d = describe("b1");

  it("always shows both get-back amounts together", () => {
    expect(bothOutcomes(d)).toBe("If $70 first: get back ~$21.79 · If $58 first: get back $3.58");
  });

  it("explains the transaction in plain words, deposit first when needed", () => {
    const plain = txSteps(d);
    expect(plain).toHaveLength(3);
    expect(plain.join(" ")).toMatch(/\$10\.00 stake/);
    expect(plain.join(" ")).not.toMatch(FORBIDDEN);
    const withDeposit = txSteps({ ...d, deposit: { needed: true, usd: 6.5 } });
    expect(withDeposit[0]).toBe("Moves $6.50 USDC from your wallet into your Before balance on Phoenix.");
  });

  it("share text", () => {
    expect(shareText(d)).toBe("I bet SOL hits $70 before $58 (33.6% chance) on Before.");
  });
});
