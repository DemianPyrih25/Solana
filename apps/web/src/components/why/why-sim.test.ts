import { describe, expect, it } from "vitest";
import { easeInOutSine, highlightPaths, nextSeed, progressAt, simulate, tallyAt, timeAxis } from "./why-sim";

describe("why-sim (port of scripts/why-paths.js)", () => {
  const sim = simulate({ price: 61.83, upper: 70, lower: 58, n: 1000, seed: 36 });
  const { finv } = timeAxis(sim.S, 0.75);

  it("seed 36 at $61.83 / $70 / $58 gives the mockup's 319 / 681", () => {
    expect(sim.upperHits).toBe(319);
    expect(sim.lowerHits).toBe(681);
  });

  it("matches the Animation Spec checkpoints", () => {
    const at = (p: number) => tallyAt(sim, finv(p));
    expect(at(0.06)).toEqual({ upper: 0, lower: 30, open: 970 });
    expect(at(0.15)).toEqual({ upper: 14, lower: 241, open: 745 });
    expect(at(0.3)).toEqual({ upper: 112, lower: 463, open: 425 });
    expect(at(0.5)).toEqual({ upper: 210, lower: 594, open: 196 });
    expect(at(0.7)).toEqual({ upper: 278, lower: 652, open: 70 });
    expect(at(1)).toEqual({ upper: 319, lower: 681, open: 0 });
  });

  it("every walk starts at the price and ends on a level", () => {
    for (let i = 0; i < sim.n; i++) {
      const s = sim.start[i]!;
      expect(sim.ys[s]).toBeCloseTo(61.83, 4);
      const last = sim.ys[s + sim.t[i]!]!;
      expect(last === 70 || last === 58).toBe(true);
    }
  });

  it("converges to b / (a + b) for other prices and seeds", () => {
    for (const [price, upper, lower] of [
      [100, 103, 97],
      [3000, 3300, 2900],
      [61.83, 63, 60],
    ] as const) {
      const quoted = (price - lower) / (upper - lower);
      let share = 0;
      for (let seed = 1; seed <= 4; seed++) share += simulate({ price, upper, lower, seed }).upperHits / 4000;
      expect(Math.abs(share - quoted)).toBeLessThan(0.025);
    }
  });

  it("picks two highlighted paths per side", () => {
    const h = highlightPaths(sim, 2);
    expect(h).toHaveLength(4);
    expect(sim.hit[h[0]!]).toBe(1);
    expect(sim.hit[h[3]!]).toBe(-1);
  });

  it("highlighted touch dots on one line stay apart", () => {
    for (const [price, seed] of [[61.83, 36], [62.4, 7], [63.1, 1234], [60.2, 99]] as const) {
      const s2 = simulate({ price, upper: 70.1, lower: 58, seed, antithetic: true });
      const h = highlightPaths(s2, 2);
      for (const sign of [1, -1]) {
        const xs = h.filter((i) => s2.hit[i] === sign).map((i) => timeAxis(s2.S, 0.75).fx(s2.t[i]!));
        if (xs.length === 2) expect(Math.abs(xs[0]! - xs[1]!)).toBeGreaterThanOrEqual(0.06);
      }
    }
  });

  it("antithetic runs stay unbiased and land close to the formula", () => {
    for (const [price, upper, lower] of [
      [61.83, 70, 58],
      [61, 70, 58],
    ] as const) {
      const quoted = (price - lower) / (upper - lower);
      const errs: number[] = [];
      let mean = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const s2 = simulate({ price, upper, lower, seed, antithetic: true });
        expect(s2.upperHits + s2.lowerHits).toBe(1000);
        const e = s2.upperHits / 1000 - quoted;
        errs.push(Math.abs(e));
        mean += e / 60;
      }
      expect(Math.abs(mean)).toBeLessThan(0.006);
      errs.sort((a, b) => a - b);
      expect(errs[Math.floor(errs.length * 0.9)]!).toBeLessThan(0.022);
    }
    // A coin flip is exactly even: every pair splits one up, one down.
    expect(simulate({ price: 64, upper: 70, lower: 58, seed: 5, antithetic: true }).upperHits).toBe(500);
  });

  it("replays (new seeds, plain paths) give new counts with the natural Monte Carlo spread", () => {
    // The explainer's run: SOL at the price where b / (a + b) = 28.6 %, plain independent paths.
    const price = 56 + 0.286 * 11;
    const counts = [11, 222, 3333, 44444, 555555, 98765, 4242, 777].map((seed) => simulate({ price, upper: 67, lower: 56, seed }).upperHits);
    expect(new Set(counts).size).toBeGreaterThanOrEqual(6);
    const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
    const sd = Math.sqrt(counts.reduce((a, b) => a + (b - mean) ** 2, 0) / counts.length);
    expect(Math.abs(mean / 1000 - 0.286)).toBeLessThan(0.015);
    // ≈ 14 paths (1.4 pt) per 1,000 in theory; clearly visible, never a near-constant count.
    expect(sd).toBeGreaterThan(5);
    expect(sd).toBeLessThan(30);
  });

  it("nextSeed never repeats the previous seed", () => {
    for (let i = 0; i < 50; i++) {
      const s = nextSeed(i);
      expect(s).not.toBe(i);
      expect(Number.isInteger(s) && s > 0).toBe(true);
    }
  });

  it("timeline: progress follows easeInOutSine over 0.6–5.4 s", () => {
    expect(progressAt(0.3)).toBe(0);
    expect(progressAt(5.4)).toBeCloseTo(1, 6);
    expect(progressAt(3)).toBeCloseTo(easeInOutSine(0.5), 6);
    expect(progressAt(1.36)).toBeCloseTo(0.06, 2);
  });
});
