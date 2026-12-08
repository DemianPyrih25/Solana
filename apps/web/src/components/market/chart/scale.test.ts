import { describe, expect, it } from "vitest";
import { autoscaleRange, dragLimit, edgePressure, expandForEdge, includePrice, lerpRange, priceAtY, yAtPrice } from "./scale";

describe("autoscaleRange", () => {
  const base = { mark: 60, upper: 68, lower: 56, paneH: 500, padPx: 50 };

  it("covers the data, the live price, the target and the floor", () => {
    const r = autoscaleRange({ ...base, data: { min: 58, max: 62 } });
    expect(r.min).toBeLessThan(56);
    expect(r.max).toBeGreaterThan(68);
  });

  it("pads each extreme by padPx of the pane", () => {
    // span 12, pad share 50/500 = 0.1 per side → total 12 / 0.8 = 15, 1.5 each side.
    const r = autoscaleRange({ ...base, data: { min: 58, max: 62 } });
    expect(r.min).toBeCloseTo(54.5, 9);
    expect(r.max).toBeCloseTo(69.5, 9);
    // So the levels land exactly padPx inside the pane.
    expect(yAtPrice(r, 68, 500)).toBeCloseTo(50, 9);
    expect(yAtPrice(r, 56, 500)).toBeCloseTo(450, 9);
  });

  it("lets the data widen the range past the levels", () => {
    const r = autoscaleRange({ ...base, data: { min: 40, max: 90 } });
    expect(r.min).toBeLessThan(40);
    expect(r.max).toBeGreaterThan(90);
  });

  it("still fits the price and levels when no bars are visible", () => {
    const r = autoscaleRange({ ...base, data: null });
    expect(r.min).toBeLessThan(56);
    expect(r.max).toBeGreaterThan(68);
  });

  it("keeps a minimum share of padding on a tall pane and caps it on a tiny one", () => {
    const tall = autoscaleRange({ ...base, data: null, paneH: 10_000, padPx: 10, minPadFrac: 0.05 });
    expect(yAtPrice(tall, 68, 10_000)).toBeCloseTo(500, 6);
    const tiny = autoscaleRange({ ...base, data: null, paneH: 40, padPx: 30 });
    // 0.3 cap: the content still gets 40 % of the pane.
    expect(yAtPrice(tiny, 68, 40)).toBeCloseTo(12, 6);
  });

  it("ignores junk inputs and handles a single price", () => {
    const r = autoscaleRange({ mark: 60, upper: Number.NaN, lower: 0, paneH: 400, padPx: 20, data: { min: Number.POSITIVE_INFINITY, max: -1 } });
    expect(r.min).toBeLessThan(60);
    expect(r.max).toBeGreaterThan(60);
    expect(autoscaleRange({ mark: Number.NaN, upper: Number.NaN, lower: Number.NaN, paneH: 400, padPx: 20, data: null })).toEqual({ min: 0, max: 1 });
  });
});

describe("edgePressure", () => {
  it("is 0 outside the zone, 0.3 on entering, 1 at the edge, capped at 2 past it", () => {
    expect(edgePressure(0, 28)).toBe(0);
    expect(edgePressure(-5, 28)).toBe(0);
    expect(edgePressure(0.001, 28)).toBeCloseTo(0.3, 3);
    expect(edgePressure(14, 28)).toBeCloseTo(0.65, 9);
    expect(edgePressure(28, 28)).toBe(1);
    expect(edgePressure(42, 28)).toBe(1.5);
    expect(edgePressure(500, 28)).toBe(2);
  });
});

describe("expandForEdge", () => {
  const range = { min: 50, max: 70 };
  const paneH = 400;

  it("leaves the range alone away from the edges", () => {
    expect(expandForEdge(range, 200, paneH, 16)).toBe(range);
    expect(expandForEdge(range, 24, paneH, 16, { zone: 24 })).toBe(range);
  });

  it("grows the top when the pointer is near, at or past the top", () => {
    const near = expandForEdge(range, 12, paneH, 100, { zone: 24, speed: 1 });
    // Pressure 0.65, 0.1 s, span 20 → +1.3.
    expect(near.max).toBeCloseTo(71.3, 9);
    expect(near.min).toBe(50);
    const edge = expandForEdge(range, 0, paneH, 100, { zone: 24, speed: 1 });
    expect(edge.max).toBeCloseTo(72, 9);
    const past = expandForEdge(range, -100, paneH, 100, { zone: 24, speed: 1 });
    // Pressure capped at 2 → +4.
    expect(past.max).toBeCloseTo(74, 9);
  });

  it("grows the bottom when the pointer is near the bottom", () => {
    const r = expandForEdge(range, paneH - 6, paneH, 100, { zone: 24, speed: 1 });
    // depth 18 of 24 → pressure 0.3 + 0.7 × 0.75 = 0.825 → −1.65.
    expect(r.min).toBeCloseTo(48.35, 9);
    expect(r.max).toBe(70);
  });

  it("only grows the edges it is allowed to", () => {
    expect(expandForEdge(range, 0, paneH, 100, { top: false })).toBe(range);
    expect(expandForEdge(range, paneH, paneH, 100, { bottom: false })).toBe(range);
    expect(expandForEdge(range, paneH, paneH, 100, { top: false }).min).toBeLessThan(50);
  });

  it("keeps growing frame after frame while the pointer is held still at the edge", () => {
    let r = range;
    const seen: number[] = [];
    for (let i = 0; i < 60; i++) {
      r = expandForEdge(r, 0, paneH, 16);
      seen.push(r.max);
    }
    // One second held at the edge: strictly increasing, and the range grows by well over half.
    expect(seen.every((v, i) => i === 0 || v > seen[i - 1]!)).toBe(true);
    expect(r.max - r.min).toBeGreaterThan(1.5 * 20);
  });

  it("is smooth: more time, more growth", () => {
    const a = expandForEdge(range, 0, paneH, 16);
    const b = expandForEdge(range, 0, paneH, 32);
    expect(b.max - 70).toBeCloseTo(2 * (a.max - 70), 9);
  });

  it("stops at the limit but never shrinks a range already past it", () => {
    const limit = dragLimit(60); // 28.2 – 91.8
    let r = range;
    for (let i = 0; i < 500; i++) r = expandForEdge(r, -50, paneH, 16, { limit });
    expect(r.max).toBeCloseTo(91.8, 9);
    const wide = { min: 10, max: 200 };
    expect(expandForEdge(wide, 0, paneH, 16, { limit })).toBe(wide);
  });

  it("ignores a zero frame, an empty pane or a missing pointer", () => {
    expect(expandForEdge(range, 0, paneH, 0)).toBe(range);
    expect(expandForEdge(range, 0, 0, 16)).toBe(range);
    expect(expandForEdge(range, Number.NaN, paneH, 16)).toBe(range);
  });
});


describe("pixel ↔ price", () => {
  const r = { min: 50, max: 70 };
  it("maps linearly, top = max", () => {
    expect(priceAtY(r, 0, 400)).toBe(70);
    expect(priceAtY(r, 400, 400)).toBe(50);
    expect(priceAtY(r, 100, 400)).toBe(65);
    expect(yAtPrice(r, 65, 400)).toBe(100);
  });
  it("lerps ranges with a clamped t", () => {
    expect(lerpRange(r, { min: 40, max: 90 }, 0.5)).toEqual({ min: 45, max: 80 });
    expect(lerpRange(r, { min: 40, max: 90 }, 2)).toEqual({ min: 40, max: 90 });
  });
});

describe("includePrice", () => {
  const r = { min: 50, max: 70 };
  it("is a no-op when the price is comfortably inside", () => {
    expect(includePrice(r, 60, 400, 20)).toBe(r);
  });
  it("raises the top so a high price sits padPx below it", () => {
    const next = includePrice(r, 75, 400, 20);
    expect(next.min).toBe(50);
    expect(yAtPrice(next, 75, 400)).toBeCloseTo(20, 9);
  });
  it("lowers the bottom so a low price sits padPx above it", () => {
    const next = includePrice(r, 45, 400, 20);
    expect(next.max).toBe(70);
    expect(yAtPrice(next, 45, 400)).toBeCloseTo(380, 9);
  });
});
