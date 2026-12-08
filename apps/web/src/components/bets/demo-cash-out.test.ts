import { describe, expect, it } from "vitest";
import { demoQuote, MARK } from "@/lib/demo/fixtures";
import { cashOutDemoBet, demoBetView, DemoError, newDemoState, placeDemoBet } from "@/lib/demo/model";
import { DEMO_QUOTE_HOLD_MS, demoCashOutError, demoCloseQuote, demoCloseResult, demoConfirmMark } from "./demo-cash-out";

const T0 = 1_765_000_000_000;
const random = () => 0.42;

function openBet() {
  const { state, bet } = placeDemoBet(newDemoState(T0), demoQuote(), { now: T0, random });
  return { state, bet };
}

describe("demoCloseQuote", () => {
  it("turns an open demo bet's live valuation into the panel's review payload, with no transaction", () => {
    const { bet } = openBet();
    const view = demoBetView(bet, 64, T0 + 60_000);
    const close = demoCloseQuote(view);
    expect(close.betId).toBe(bet.id);
    expect(close.mode).toBe("cashout");
    expect(close.cashOutValue).toBe(view.cashOutValue);
    expect(close.liveChance).toBe(view.liveChance);
    expect(close.mark).toBe(64);
    expect(close.txBase64).toBe("");
    expect(close.txInfo.programs).toEqual([]);
    expect(close.lines).toEqual([]);
    // The value at the price it was placed is close to the stake less the exit fee: never above it.
    expect(demoCloseQuote(demoBetView(bet, MARK, T0)).cashOutValue).toBeLessThan(10);
  });

  it("refuses a bet without a live price, and a settled bet", () => {
    const { bet } = openBet();
    expect(() => demoCloseQuote(demoBetView(bet, undefined, T0))).toThrowError(DemoError);
    const { state } = openBet();
    const settled = cashOutDemoBet(state, bet.id, 64, T0 + 1000).state.bets[0]!;
    expect(() => demoCloseQuote(demoBetView(settled, 64, T0 + 2000))).toThrowError(/already settled/);
  });
});

describe("demoCloseResult", () => {
  it("reports the credited value, no signature and no Solscan link", () => {
    const { state, bet } = openBet();
    const { state: after, value } = cashOutDemoBet(state, bet.id, 64, T0 + 60_000);
    const r = demoCloseResult(demoBetView(after.bets[0]!, undefined, T0 + 60_000), value);
    expect(r.kind).toBe("close");
    expect(r.status).toBe("CASHED_OUT");
    expect(r.signature).toBeNull();
    expect(r.solscanUrl).toBeNull();
    expect(r.outcome).toBe("confirmed");
    expect(r.bet?.returned).toBe(value);
    expect(after.balance).toBeCloseTo(90 + value, 2);
  });
});

describe("demoCashOutError", () => {
  it("offers a retry for price problems only", () => {
    expect(demoCashOutError(new DemoError("NO_PRICE", "Live prices are unavailable right now. Try again shortly."))).toEqual({
      message: "Live prices are unavailable right now. Try again shortly.",
      retry: "build",
    });
    expect(demoCashOutError(new DemoError("NOT_OPEN", "x")).retry).toBe("none");
    expect(demoCashOutError(new DemoError("NOT_FOUND", "gone")).retry).toBe("none");
    expect(demoCashOutError(new Error("network")).retry).toBe("build");
  });
});

describe("demoConfirmMark (the amount paid is the amount shown)", () => {
  it("settles at the review's own mark while the review is held", () => {
    expect(demoConfirmMark({ mark: 61.23 }, 1_000, 1_000 + DEMO_QUOTE_HOLD_MS)).toBe(61.23);
    expect(demoConfirmMark({ mark: 61.23 }, 1_000, 4_000)).toBe(61.23);
  });
  it("asks for a fresh review once the shown amount is too old", () => {
    expect(demoConfirmMark({ mark: 61.23 }, 1_000, 1_001 + DEMO_QUOTE_HOLD_MS)).toBeNull();
  });
  it("never settles without a review or a price", () => {
    expect(demoConfirmMark({ mark: 61.23 }, 0, 5)).toBeNull();
    expect(demoConfirmMark({ mark: 0 }, 1_000, 1_500)).toBeNull();
  });
});
