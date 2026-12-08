/** One-time Phoenix setup cost (item 14): measured constants and the ticket line's logic. */
import { describe, expect, it } from "vitest";
import {
  ACCOUNT_HEADER_BYTES,
  FIRST_BET_SETUP_LAMPORTS,
  FIRST_BET_SETUP_SOL,
  PHOENIX_SETUP_ACCOUNTS,
  RENT_LAMPORTS_PER_BYTE,
  setupLine,
  setupSolText,
  setupState,
  setupUsdText,
} from "./setup-cost";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

describe("measured setup accounts", () => {
  it("are the three accounts a first-time Phoenix bettor creates, with their on-chain sizes and lamports", () => {
    expect(PHOENIX_SETUP_ACCOUNTS.map((a) => [a.bytes, a.lamports])).toEqual([
      [5_360, 27_879_040], // cross-margin trader account, 128 max positions
      [280, 2_072_640], // isolated child trader account, 1 max position
      [1_216, 6_827_520], // conditional-orders (TP/SL) account
    ]);
  });

  it("each amount is exactly the rent-exempt minimum for its size at today's rent rate", () => {
    for (const a of PHOENIX_SETUP_ACCOUNTS) expect(a.lamports).toBe((ACCOUNT_HEADER_BYTES + a.bytes) * RENT_LAMPORTS_PER_BYTE);
  });

  it("cites a real mainnet transaction and account for every amount", () => {
    for (const a of PHOENIX_SETUP_ACCOUNTS) {
      expect(a.sourceTx).toMatch(BASE58);
      expect(a.sourceTx.length).toBeGreaterThanOrEqual(86);
      expect(a.sourceTx.length).toBeLessThanOrEqual(88);
      expect(a.sourceAccount).toMatch(BASE58);
      expect(a.sourceAccount.length).toBeGreaterThanOrEqual(32);
      expect(a.sourceAccount.length).toBeLessThanOrEqual(44);
    }
  });

  it("totals 36,779,200 lamports ≈ 0.0368 SOL", () => {
    expect(FIRST_BET_SETUP_LAMPORTS).toBe(36_779_200);
    expect(FIRST_BET_SETUP_SOL).toBeCloseTo(0.0367792, 10);
    expect(setupSolText()).toBe("≈ 0.037 SOL");
  });
});

describe("setupState", () => {
  it("is 'needed' only when the server says the wallet has no Phoenix trader account", () => {
    expect(setupState({ wallet: "W", registered: false, loading: false, error: false })).toBe("needed");
  });
  it("is 'none' for a registered wallet and while its state is loading (no flash)", () => {
    expect(setupState({ wallet: "W", registered: true, loading: false, error: false })).toBe("none");
    expect(setupState({ wallet: "W", registered: undefined, loading: true, error: false })).toBe("none");
  });
  it("is 'maybe' (informational) with no real wallet yet, or when the state couldn't be read", () => {
    expect(setupState({ wallet: null, registered: undefined, loading: false, error: false })).toBe("maybe");
    expect(setupState({ wallet: "W", registered: undefined, loading: false, error: true })).toBe("maybe");
  });
});

describe("setupLine", () => {
  it("shows SOL and its live dollar value, never as part of the stake", () => {
    const l = setupLine("needed", 59.6)!;
    expect(l.label).toBe("One-time setup");
    expect(l.sub).toMatch(/first bet only/i);
    expect(l.value).toBe("≈ 0.037 SOL");
    expect(l.valueSub).toBe("~$2.19 · not from your stake");
  });
  it("words the informational variant as conditional, and drops the dollars without a SOL price", () => {
    const l = setupLine("maybe", undefined)!;
    expect(l.sub).toMatch(/if your wallet is new to Phoenix/);
    expect(l.valueSub).toBe("not from your stake");
  });
  it("has no row for a registered wallet", () => {
    expect(setupLine("none", 60)).toBeNull();
  });
  it("for a wallet new to Phoenix, replaces the Network line and folds its fee in (item 14)", () => {
    const l = setupLine("needed", 59.6, 0.0000225)!;
    expect(l.replacesNetwork).toBe(true);
    expect(l.sub).toMatch(/network fee/);
    expect(l.value).toBe("≈ 0.037 SOL");
    expect(l.valueSub).toBe("~$2.19 · not from your stake");
    expect(setupLine("maybe", 59.6, 0.0000225)!.replacesNetwork).toBe(false);
    expect(setupLine("maybe", 59.6, 0.0000225)!.value).toBe("≈ 0.037 SOL");
  });
  it("never claims the rent is refundable", () => {
    for (const s of ["needed", "maybe"] as const) expect(JSON.stringify(setupLine(s, 60))).not.toMatch(/refund/i);
  });
  it("formats dollars only for a positive price", () => {
    expect(setupUsdText(0)).toBeNull();
    expect(setupUsdText(100)).toBe("~$3.68");
  });
});
