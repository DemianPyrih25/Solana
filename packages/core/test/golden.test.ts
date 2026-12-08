/**
 * Golden tests: the TS port vs reference/bet.py (PLAN Appendix A, §8.2).
 * Regenerate golden.json with `pnpm --filter @before/core golden`.
 *
 * Tolerance: the plan asks for 1¢; dollar values are checked at 1e-6 (far stricter) and
 * probabilities/times at 1e-9/1e-6, so any formula drift shows up long before it reaches a cent.
 */
import { describe, expect, it } from "vitest";
import { cashOut, estimatedExitVwap, feePerSide, holdValue, REFERENCE_MARKETS } from "../src/index";
import golden from "./golden.json";
import { mustQuote, quoteInputOf, type GoldenInput } from "./helpers";

const CENT = 0.01;
const USD_STRICT = 1e-6;

interface GoldenCase {
  name: string;
  input: GoldenInput;
  output: Record<string, number | boolean>;
}

const num = (c: GoldenCase, k: string): number => {
  const v = c.output[k];
  if (typeof v !== "number") throw new Error(`${c.name}: ${k} missing`);
  return v;
};

function checkCase(c: GoldenCase) {
  const q = mustQuote(quoteInputOf(c.input));
  const o = q.outcomes;
  const s = q.sizing;
  const t = q.timing;
  expect(s.lots, `${c.name} lots`).toBe(num(c, "lots"));
  expect(s.ok, `${c.name} ok`).toBe(c.output["ok"]);
  const close = (got: number, key: string, tol: number) =>
    expect(Math.abs(got - num(c, key)), `${c.name} ${key}: ${got} vs ${num(c, key)}`).toBeLessThanOrEqual(tol);
  close(q.chance, "P", 1e-12);
  close(q.notional, "N", USD_STRICT);
  close(q.leverage, "lev", 1e-9);
  close(s.liqAtEntry, "liq0", USD_STRICT);
  close(s.liqAfterFunding, "liqH", USD_STRICT);
  close(s.bankruptcy, "bk", USD_STRICT);
  // SL limit is an integer tick count: allow one tick where Python's float floor/ceil without
  // slack lands on the neighbouring tick (see orders.ts / snap.ts TICK_EPS).
  close(q.slExecutionPrice, "sl_exec", Math.max(USD_STRICT, c.input.tick * 1.000001));
  close(o.getBackIfTarget, "R_win", USD_STRICT);
  close(o.getBackIfTargetMin, "R_win_min", USD_STRICT);
  close(o.getBackIfStop, "R_lose", USD_STRICT);
  close(o.impliedPrice, "pi", 1e-9);
  close(o.cost, "cost", USD_STRICT);
  close(o.builderRevenue, "rev", USD_STRICT);
  close(t.mean, "mean", 1e-9);
  close(t.meanIfUp, "eup", 1e-9);
  close(t.meanIfDown, "edn", 1e-9);
  close(t.median, "med", 1e-6);
  close(t.p90, "q90", 1e-6);
  close(t.within1d, "p1d", 1e-9);
  close(t.within7d, "p7d", 1e-9);
  return q;
}

const g = golden as unknown as {
  examples: GoldenCase[];
  presets: GoldenCase[];
  symmetric: GoldenCase[];
  random: GoldenCase[];
  cashout: { base: string; rows: { mark: number; P: number; V: number; hold: number }[] };
};

describe("golden: worked examples A, B, C (§4.8)", () => {
  it.each(g.examples.map((c) => [c.name, c] as const))("%s matches bet.py", (_n, c) => {
    checkCase(c);
  });

  it("A matches the numbers printed in PLAN §4.8 / Appendix A (1¢)", () => {
    const a = checkCase(g.examples[0]!);
    const o = a.outcomes;
    expect(a.sizing.lots).toBe(152);
    expect(a.notional).toBeCloseTo(94.29, 2);
    expect(a.leverage).toBeCloseTo(9.4, 1);
    expect(Math.abs(a.sizing.liqAtEntry - 56.83)).toBeLessThan(CENT);
    expect(Math.abs(a.sizing.liqAfterFunding - 57.35)).toBeLessThan(CENT);
    expect(Math.abs(a.sizing.liqBound - 57.42)).toBeLessThan(CENT);
    expect(Math.abs(a.sizing.bankruptcy - 56.25)).toBeLessThan(CENT);
    expect(a.slExecutionPrice).toBeCloseTo(56.31, 6);
    expect(Math.abs(a.sizing.denominator - 0.1054)).toBeLessThan(1e-4);
    expect(Math.abs(a.sizing.notionalLiq - 94.84)).toBeLessThan(CENT);
    expect(Math.abs(a.sizing.notionalIm - 244.8)).toBeLessThan(CENT);
    expect(Math.abs(o.getBackIfTarget - 21.79)).toBeLessThan(CENT);
    expect(Math.abs(o.getBackIfTargetMin - 21.27)).toBeLessThan(CENT);
    expect(Math.abs(o.getBackIfStop - 3.58)).toBeLessThan(CENT);
    expect(Math.abs(o.cost - 0.3)).toBeLessThan(CENT);
    expect(Math.abs(o.builderRevenue - 0.094)).toBeLessThan(0.001);
    expect(Math.abs(o.win - 11.79)).toBeLessThan(CENT);
    expect(Math.abs(o.loss - 6.42)).toBeLessThan(CENT);
    expect(o.impliedPrice * 100).toBeCloseTo(35.3, 1);
    expect(Math.abs(o.fees.open - 0.08)).toBeLessThan(0.001);
    expect(Math.abs(o.fees.closeAtTarget - 0.09)).toBeLessThan(0.001);
    expect(Math.abs(o.fees.closeAtStop - 0.075)).toBeLessThan(0.001);
    expect(Math.abs(o.funding.ifTarget - 0.14)).toBeLessThan(CENT);
    expect(Math.abs(o.funding.ifStop - 0.09)).toBeLessThan(CENT);
    expect(a.chance * 100).toBeCloseTo(33.6, 1);
    expect(a.distances.a * 100).toBeCloseTo(12.85, 2);
    expect(a.distances.b * 100).toBeCloseTo(6.5, 2);
    expect(a.timing.mean).toBeCloseTo(3.8, 1);
    expect(a.timing.meanIfUp).toBeCloseTo(4.9, 1);
    expect(a.timing.meanIfDown).toBeCloseTo(3.3, 1);
    expect(a.timing.median).toBeCloseTo(2.8, 1);
    expect(a.timing.p90).toBeCloseTo(8.3, 1);
    expect(a.timing.within1d).toBeCloseTo(0.15, 2);
    expect(1 - a.timing.within7d).toBeCloseTo(0.15, 2);
    expect(Math.round(1 / (1 - a.timing.within7d))).toBe(7); // "about 1 in 7 take over a week"
  });

  it("B and C match the numbers printed in PLAN §4.8 (1¢)", () => {
    const b = mustQuote(quoteInputOf(g.examples[1]!.input));
    expect(b.sizing.lots).toBe(91);
    expect(Math.abs(b.notional - 56.45)).toBeLessThan(CENT);
    expect(Math.abs(b.sizing.liqAtEntry - 71.35)).toBeLessThan(CENT);
    expect(Math.abs(b.sizing.liqAfterFunding - 70.85)).toBeLessThan(CENT);
    expect(Math.abs(b.sizing.liqBound - 70.7)).toBeLessThan(CENT);
    expect(Math.abs(b.sizing.bankruptcy - 72.21)).toBeLessThan(CENT);
    expect(b.slExecutionPrice).toBeCloseTo(72.13, 6);
    expect(Math.abs(b.outcomes.getBackIfTarget - 13.62)).toBeLessThan(CENT);
    expect(Math.abs(b.outcomes.getBackIfStop - 2.7)).toBeLessThan(CENT);
    expect(Math.abs(b.outcomes.cost - 0.05)).toBeLessThan(CENT);
    expect(b.chance * 100).toBeCloseTo(66.4, 1);

    const c = mustQuote(quoteInputOf(g.examples[2]!.input));
    expect(c.sizing.lots).toBe(107);
    expect(Math.abs(c.notional - 78.11)).toBeLessThan(CENT);
    expect(Math.abs(c.sizing.liqAtEntry - 65.24)).toBeLessThan(CENT);
    expect(Math.abs(c.sizing.liqAfterFunding - 66.23)).toBeLessThan(CENT);
    expect(Math.abs(c.sizing.liqBound - 66.33)).toBeLessThan(CENT);
    expect(Math.abs(c.outcomes.getBackIfTarget - 22.5)).toBeLessThan(CENT);
    expect(Math.abs(c.outcomes.getBackIfStop - 3.29)).toBeLessThan(CENT);
  });
});

describe("golden: cash-out table for A (§4.7, §4.8)", () => {
  const a = g.examples[0]!.input;
  const market = REFERENCE_MARKETS.SOL;
  const f = feePerSide(market);
  const q = 152 * a.lot;
  const printed: Record<number, [number, number]> = {
    59: [5.22, 5.16], 60: [6.74, 6.65], 62.03: [9.82, 9.7], 66: [15.85, 15.74], 69.5: [21.16, 21.14],
  };
  it.each(g.cashout.rows.map((r) => [r.mark, r] as const))("mark %s", (_m, r) => {
    const V = cashOut({
      direction: "up",
      collateral: a.C - f * (q * a.P0),
      unsettledFunding: 0,
      size: q,
      fillPrice: a.P0,
      exitVwap: estimatedExitVwap("up", r.mark),
      fee: f,
    });
    const hold = holdValue({
      direction: "up", mark: r.mark, upper: a.U, lower: a.L, stake: a.C, size: q, fillPrice: a.P0,
      fee: f, fundingPerDay: a.phi, sigma: a.sig,
    });
    expect(Math.abs(hold.chance - r.P)).toBeLessThan(1e-12);
    expect(Math.abs(V - r.V)).toBeLessThan(USD_STRICT);
    expect(Math.abs(hold.value - r.hold)).toBeLessThan(USD_STRICT);
    const [pv, ph] = printed[r.mark]!;
    expect(Math.abs(V - pv)).toBeLessThan(CENT);
    expect(Math.abs(hold.value - ph)).toBeLessThan(CENT);
  });
});

describe("golden: presets (§5.2 F4)", () => {
  const printed: Record<string, [number, number, number]> = {
    "preset-coin-flip": [15.56, 3.88, 21.5 / 24],
    "preset-1-in-3": [21.02, 4.02, 1.7],
    "preset-1-in-4": [26.07, 4.19, 2.3],
    "preset-safer": [13.44, 2.52, 1.7],
    "preset-quick": [15.05, 4.35, 14 / 24],
  };
  it.each(g.presets.map((c) => [c.name, c] as const))("%s", (name, c) => {
    const q = checkCase(c);
    const [win, lose, med] = printed[name]!;
    expect(Math.abs(q.outcomes.getBackIfTarget - win)).toBeLessThan(CENT);
    expect(Math.abs(q.outcomes.getBackIfStop - lose)).toBeLessThan(CENT);
    expect(Math.abs(q.timing.median - med)).toBeLessThan(0.05);
    // "No preset triggers the cost warning by default."
    expect(q.issues.map((i) => i.code)).not.toContain("COST_HIGH");
    expect(q.blocked).toBe(false);
  });
});

describe("golden: symmetric table (§4.3.4)", () => {
  // range → [leverage, overhead pts, fees+funding, median h, mean h, guard]
  const printed: Record<string, [number, number, number, number, number, "blocked" | "warn" | "ok"]> = {
    "sym-1pct": [22.6, 10.2, 0.47, 0.9, 1.1, "blocked"],
    "sym-2pct": [18.4, 5.2, 0.39, 3.4, 4.5, "blocked"],
    "sym-3pct": [15.5, 3.6, 0.34, 7.7, 10.2, "warn"],
    "sym-4pct": [13.3, 2.8, 0.3, 13.8, 18.2, "ok"],
    "sym-5pct": [11.7, 2.4, 0.28, 21.5, 28.4, "ok"],
    "sym-8pct": [8.4, 1.8, 0.25, 2.3 * 24, 3.0 * 24, "ok"],
    "sym-10pct": [7.1, 1.7, 0.24, 3.6 * 24, 4.7 * 24, "ok"],
  };
  it.each(g.symmetric.map((c) => [c.name, c] as const))("%s", (name, c) => {
    const q = checkCase(c);
    const [lev, pts, cost, medH, meanH, guard] = printed[name]!;
    expect(Math.abs(q.leverage - lev)).toBeLessThan(0.05);
    expect(Math.abs(q.overheadPts - pts)).toBeLessThan(0.05);
    expect(Math.abs(q.outcomes.cost - cost)).toBeLessThan(CENT);
    const hTol = medH > 48 ? 0.05 * 24 : 0.05;
    expect(Math.abs(q.timing.median * 24 - medH)).toBeLessThan(hTol);
    expect(Math.abs(q.timing.mean * 24 - meanH)).toBeLessThan(hTol);
    const got = q.blocked ? "blocked" : q.issues.some((i) => i.severity === "warn") ? "warn" : "ok";
    expect(got).toBe(guard);
  });
});

describe("golden: 200 random valid cases", () => {
  it("has 200 cases", () => expect(g.random).toHaveLength(200));
  it.each(g.random.map((c) => [c.name, c] as const))("%s", (_n, c) => {
    checkCase(c);
  });
});
