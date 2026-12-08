import { describe, expect, it } from "vitest";
import { mockBet, type MockMarket } from "./model";

// PLAN §4.8 inputs: SOL mark $62.03, σ 4.6%/day, φ 0.03%/day, φ_s 0.1%/day.
const SOL: MockMarket = { lot: 0.01, tick: 0.01, maintenance: 0.02, maxLeverage: 25, sigma: 0.046, phi: 0.0003, phi7max: 0.001 };

describe("mock model (PLAN Appendix A port)", () => {
  const A = mockBet({ mark: 62.03, upper: 70, lower: 58, stake: 10, direction: "up", market: SOL });

  it("example A: SOL $70 before $58, $10 up-first", () => {
    expect(A.chance).toBeCloseTo(0.336, 3);
    expect(A.sizing.lots).toBe(152);
    expect(A.outcomes.getBackIfTarget).toBeCloseTo(21.79, 1);
    expect(A.outcomes.getBackIfStop).toBeCloseTo(3.58, 1);
    expect(A.outcomes.cost).toBeCloseTo(0.3, 1);
    expect(A.ok).toBe(true);
  });

  it("worst case is the stake; outcomes stay inside [0, ∞)", () => {
    expect(A.outcomes.worstCase).toBe(0);
    expect(A.outcomes.getBackIfStop).toBeGreaterThanOrEqual(0);
    expect(A.outcomes.getBackIfTargetMin).toBeLessThanOrEqual(A.outcomes.getBackIfTarget);
  });

  it("closer levels cost more (overhead rises as the range shrinks)", () => {
    const wide = mockBet({ mark: 62.03, upper: 62.03 * 1.05, lower: 62.03 * 0.95, stake: 10, direction: "up", market: SOL });
    const tight = mockBet({ mark: 62.03, upper: 62.03 * 1.02, lower: 62.03 * 0.98, stake: 10, direction: "up", market: SOL });
    expect(tight.overheadPts).toBeGreaterThan(wide.overheadPts);
    expect(tight.overheadPts).toBeGreaterThan(5);
  });

  it("down-first mirrors up-first", () => {
    const D = mockBet({ mark: 62.03, upper: 70, lower: 58, stake: 10, direction: "down", market: SOL });
    expect(D.chance).toBeCloseTo(1 - A.chance, 6);
    expect(D.outcomes.getBackIfTarget).toBeGreaterThan(10);
  });
});
