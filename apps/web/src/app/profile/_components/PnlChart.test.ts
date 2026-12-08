import { describe, expect, it } from "vitest";
import { pnlScale } from "./PnlChart";

describe("pnlScale", () => {
  it("sizes the grid to a small loss so −$0.30 sits visibly below $0", () => {
    const { lo, hi, ticks } = pnlScale([-0.3]);
    expect(ticks).toContain(0);
    expect(lo).toBeLessThanOrEqual(-0.3);
    // The loss covers a real share of the grid (it used to be 0.3 of a $20 range: 1.5 %).
    expect(0.3 / (hi - lo)).toBeGreaterThan(0.2);
  });
  it("keeps $0 an exact tick on fractional steps", () => {
    const { ticks } = pnlScale([-0.27, 0.05]);
    expect(ticks.filter((v) => v === 0)).toHaveLength(1);
    expect(ticks.length).toBeGreaterThanOrEqual(5);
  });
  it("still uses round steps for larger P&L", () => {
    const { step, ticks } = pnlScale([12.4, -3.1]);
    expect(step).toBe(5);
    expect(ticks[0]).toBe(-5);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(12.4);
  });
  it("empty window: a $0 line on a $1 grid", () => {
    const { ticks } = pnlScale([]);
    expect(ticks).toContain(0);
  });
});
