import { describe, expect, it } from "vitest";
import { cashOutDemoBet, demoBetView, newDemoState, placeDemoBet } from "@/lib/demo/model";
import { demoQuote } from "@/lib/demo/fixtures";
import { holdAverage, worthAt } from "./bet-math";

const T0 = 1_765_000_000_000;

describe("holdAverage", () => {
  it("weights the two quoted amounts by the chance", () => {
    const bet = { getBackIfTarget: 24.12, getBackIfStop: 4.04 };
    expect(holdAverage(bet, 0.285)).toBeCloseTo(4.04 + 0.285 * 20.08, 10);
    expect(holdAverage(bet, 0)).toBe(4.04);
    expect(holdAverage(bet, 1)).toBeCloseTo(24.12, 10);
  });

  it("matches worthAt at the same chance", () => {
    const bet = { direction: "up" as const, upper: 67, lower: 56, getBackIfTarget: 23.72, getBackIfStop: 3.97 };
    const p = 59.3;
    expect(worthAt(bet, p)).toBeCloseTo(holdAverage(bet, (p - 56) / 11), 10);
  });

  it("is an average, not the cash-out value: a live demo bet's cash-out differs from it (fees in, no funding to come)", () => {
    const { state, bet } = placeDemoBet(newDemoState(T0), demoQuote(), { now: T0, random: () => 0.42 });
    const mark = (bet.upper + bet.lower) / 2;
    const view = demoBetView(bet, mark, T0 + 60_000);
    expect(view.cashOutValue).not.toBeNull();
    expect(view.liveChance).not.toBeNull();
    const avg = holdAverage(view, view.liveChance ?? 0);
    // Close but not equal: the screens label this "hold, avg" / "≈", never "= cash-out value".
    expect(Math.abs((view.cashOutValue ?? 0) - avg)).toBeLessThan(bet.stake * 0.05);
    expect(view.cashOutValue).not.toBeCloseTo(avg, 4);
    // The cash-out still credits exactly the shown value.
    const out = cashOutDemoBet(state, bet.id, mark, T0 + 60_000);
    expect(out.value).toBeCloseTo(view.cashOutValue ?? 0, 2);
  });
});
