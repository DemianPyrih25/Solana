import { describe, expect, it } from "vitest";
import {
  expectedTouchDays,
  FF_EXPECTED_STEPS,
  FF_MAX_MS,
  FF_MIN_MS,
  FF_TARGET_MS,
  frameIndex,
  gaussian,
  outcomeOfHit,
  playbackMs,
  realizedSigmaDay,
  seededRandom,
  simHoursPerSecond,
  simulateWalk,
} from "./fast-forward";

const BASE = { start: 62.03, upper: 70, lower: 58, sigmaDay: 0.045 } as const;

describe("simulateWalk: touch detection", () => {
  it("ends exactly on the level it touched, with every earlier price strictly between the levels", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const w = simulateWalk({ ...BASE, seed });
      const last = w.prices[w.prices.length - 1]!;
      expect(last).toBe(w.hit === "upper" ? BASE.upper : BASE.lower);
      expect(w.prices[0]).toBe(BASE.start);
      for (let i = 0; i < w.prices.length - 1; i++) {
        expect(w.prices[i]!).toBeGreaterThan(BASE.lower);
        expect(w.prices[i]!).toBeLessThan(BASE.upper);
      }
      expect(w.forced).toBe(false);
      expect(w.simDays).toBeCloseTo((w.prices.length - 1) * w.dtDays, 12);
    }
  });

  it("is deterministic for a seed (Replay re-makes the same path) and differs across seeds", () => {
    const a = simulateWalk({ ...BASE, seed: 42 });
    const b = simulateWalk({ ...BASE, seed: 42 });
    expect(b.prices).toEqual(a.prices);
    expect(b.hit).toBe(a.hit);
    expect(simulateWalk({ ...BASE, seed: 43 }).prices).not.toEqual(a.prices);
  });

  it("touches the upper level first with the quoted driftless chance (P0 − L)/(U − L)", () => {
    const n = 3000;
    let up = 0;
    for (let seed = 1; seed <= n; seed++) if (simulateWalk({ ...BASE, seed, expectedSteps: 60 }).hit === "upper") up++;
    const chance = (BASE.start - BASE.lower) / (BASE.upper - BASE.lower); // 0.336
    // Binomial sd ≈ 0.86 pt at n = 3000; the discrete overshoot adds a small bias. 3 pt is generous.
    expect(Math.abs(up / n - chance)).toBeLessThan(0.03);
  });

  it("maps the touch to the bet's side: target for an up bet at the upper level, stop for a down bet", () => {
    expect(outcomeOfHit({ target: 70, upper: 70 }, "upper")).toBe("target");
    expect(outcomeOfHit({ target: 70, upper: 70 }, "lower")).toBe("stop");
    expect(outcomeOfHit({ target: 58, upper: 70 }, "lower")).toBe("target");
    expect(outcomeOfHit({ target: 58, upper: 70 }, "upper")).toBe("stop");
  });

  it("takes the nearer level only if the safety cap ends a walk (flagged forced)", () => {
    const w = simulateWalk({ ...BASE, seed: 7, expectedSteps: 1000, maxSteps: 1000 });
    // With E = 1000 steps and a 1000-step cap some seeds run out; find one.
    let forced = w;
    for (let seed = 1; seed < 200 && !forced.forced; seed++) forced = simulateWalk({ ...BASE, seed, expectedSteps: 1000, maxSteps: 1000 });
    expect(forced.forced).toBe(true);
    expect(forced.prices[forced.prices.length - 1]).toBe(forced.hit === "upper" ? BASE.upper : BASE.lower);
  });

  it("rejects a start outside the levels and a non-positive volatility", () => {
    expect(() => simulateWalk({ ...BASE, start: 71, seed: 1 })).toThrow(RangeError);
    expect(() => simulateWalk({ ...BASE, sigmaDay: 0, seed: 1 })).toThrow(RangeError);
  });
});

describe("simulateWalk: volatility scaling", () => {
  it("each step moves the price by the real volatility over its time step: sd = σ_day · P0 · √dt", () => {
    const w = simulateWalk({ ...BASE, seed: 5, expectedSteps: 4000, maxSteps: 400_000 });
    const inc: number[] = [];
    for (let i = 1; i < w.prices.length - 1; i++) inc.push(w.prices[i]! - w.prices[i - 1]!);
    const mean = inc.reduce((s, x) => s + x, 0) / inc.length;
    const sd = Math.sqrt(inc.reduce((s, x) => s + (x - mean) ** 2, 0) / (inc.length - 1));
    const expected = BASE.sigmaDay * BASE.start * Math.sqrt(w.dtDays);
    expect(inc.length).toBeGreaterThan(500);
    expect(Math.abs(sd / expected - 1)).toBeLessThan(0.08);
  });

  it("time step dt = E[τ]/N with E[τ] = (P0 − L)(U − P0)/σ_p², so an average path is N steps", () => {
    const E = expectedTouchDays(BASE.start, BASE.upper, BASE.lower, BASE.sigmaDay);
    expect(E).toBeCloseTo(((62.03 - 58) * (70 - 62.03)) / (0.045 * 62.03) ** 2, 10);
    const w = simulateWalk({ ...BASE, seed: 1 });
    expect(w.expectedDays).toBeCloseTo(E, 10);
    expect(w.dtDays).toBeCloseTo(E / FF_EXPECTED_STEPS, 12);
    // Mean path length over many seeds ≈ N (E[τ] in steps).
    let steps = 0;
    const n = 1500;
    for (let seed = 1; seed <= n; seed++) steps += simulateWalk({ ...BASE, seed, expectedSteps: 80 }).prices.length - 1;
    expect(steps / n / 80).toBeGreaterThan(0.9);
    expect(steps / n / 80).toBeLessThan(1.15);
  });

  it("twice the volatility: the same seeded path in price, a quarter of the simulated time (played 4× faster)", () => {
    const a = simulateWalk({ ...BASE, seed: 11 });
    const b = simulateWalk({ ...BASE, sigmaDay: BASE.sigmaDay * 2, seed: 11 });
    expect(b.prices.length).toBe(a.prices.length);
    b.prices.forEach((p, i) => expect(p).toBeCloseTo(a.prices[i]!, 9));
    expect(b.simDays).toBeCloseTo(a.simDays / 4, 9);
    expect(simHoursPerSecond(b, playbackMs(b))).toBeCloseTo(simHoursPerSecond(a, playbackMs(a)) / 4, 6);
  });
});

describe("playback", () => {
  it("an average-length path plays in ~10 s; long paths speed up (≤ 14 s), short ones slow down (≥ 4 s)", () => {
    expect(playbackMs({ simDays: 3, expectedDays: 3 })).toBe(FF_TARGET_MS);
    expect(playbackMs({ simDays: 1.2, expectedDays: 1 })).toBe(12_000);
    expect(playbackMs({ simDays: 9, expectedDays: 1 })).toBe(FF_MAX_MS);
    expect(playbackMs({ simDays: 0.05, expectedDays: 1 })).toBe(FF_MIN_MS);
    // Speed: simulated hours per second.
    expect(simHoursPerSecond({ simDays: 9 }, FF_MAX_MS)).toBeCloseTo((9 * 24) / 14, 9);
  });

  it("frameIndex runs 0 → last over the playback and clamps", () => {
    const w = { prices: Array.from({ length: 101 }, (_, i) => i) };
    expect(frameIndex(w, 0, 10_000)).toBe(0);
    expect(frameIndex(w, 5_000, 10_000)).toBe(50);
    expect(frameIndex(w, 10_000, 10_000)).toBe(100);
    expect(frameIndex(w, 99_999, 10_000)).toBe(100);
    expect(frameIndex(w, -5, 10_000)).toBe(0);
  });
});

describe("realizedSigmaDay", () => {
  it("is the sample stdev of 1h log returns × √24", () => {
    const r = [0.01, -0.01, 0.02, -0.02, 0.01, -0.01, 0.015, -0.015, 0.005, -0.005, 0.01, -0.01];
    const closes = [100];
    for (const x of r) closes.push(closes[closes.length - 1]! * Math.exp(x));
    const mean = r.reduce((s, x) => s + x, 0) / r.length;
    const sd = Math.sqrt(r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1));
    expect(realizedSigmaDay(closes)).toBeCloseTo(sd * Math.sqrt(24), 10);
  });

  it("returns null with too few returns or no movement, and skips bad closes", () => {
    expect(realizedSigmaDay([100, 101, 102])).toBeNull();
    expect(realizedSigmaDay(Array.from({ length: 30 }, () => 100))).toBeNull();
    const noisy = Array.from({ length: 30 }, (_, i) => (i % 2 ? 101 : 100));
    const withGaps = [...noisy.slice(0, 10), 0, Number.NaN, ...noisy.slice(10)];
    expect(realizedSigmaDay(withGaps)).not.toBeNull();
  });
});

describe("seeded RNG", () => {
  it("gaussian draws have mean ≈ 0 and sd ≈ 1", () => {
    const z = gaussian(seededRandom(9));
    let s = 0;
    let s2 = 0;
    const n = 20_000;
    for (let i = 0; i < n; i++) {
      const x = z();
      s += x;
      s2 += x * x;
    }
    expect(Math.abs(s / n)).toBeLessThan(0.03);
    expect(Math.abs(Math.sqrt(s2 / n) - 1)).toBeLessThan(0.03);
  });
});
