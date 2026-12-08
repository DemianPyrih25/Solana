import { describe, expect, it } from "vitest";
import { betWindow, candleCount, downsamplePoints, MAX_PATH_POINTS, pathTimeframe, pointsOf, recordedPath, type PricePoint } from "./price-path";

const T = 1_796_700_000; // unix s
const H = 3600;

describe("pathTimeframe: finest candles that keep the request bounded", () => {
  it("uses 1m candles for bets up to a day (and a bit)", () => {
    expect(pathTimeframe(T, T + 70).timeframe).toBe("1m");
    expect(pathTimeframe(T, T + 24 * H)).toMatchObject({ timeframe: "1m", frameSec: 60 });
    expect(pathTimeframe(T, T + 24 * H).count).toBeLessThanOrEqual(MAX_PATH_POINTS);
  });

  it("goes coarser for longer bets, never past the cap", () => {
    expect(pathTimeframe(T, T + 2 * 24 * H).timeframe).toBe("5m");
    expect(pathTimeframe(T, T + 10 * 24 * H).timeframe).toBe("15m");
    expect(pathTimeframe(T, T + 60 * 24 * H).timeframe).toBe("1h");
    for (const days of [0.01, 1, 3, 9, 30, 90, 400, 3000]) {
      expect(pathTimeframe(T, T + days * 24 * H).count).toBeLessThanOrEqual(MAX_PATH_POINTS);
    }
  });

  it("counts the candles containing both ends", () => {
    expect(candleCount(120, 120, 60)).toBe(1);
    expect(candleCount(119, 121, 60)).toBe(2);
    expect(candleCount(0, 3600, 60)).toBe(61);
  });
});

describe("downsamplePoints", () => {
  const walk: PricePoint[] = Array.from({ length: 1000 }, (_, i) => ({ time: i, price: 100 + Math.sin(i / 7) * 3 + (i === 500 ? 20 : 0) }));

  it("keeps at most `max` points, the first and the last exactly, in time order", () => {
    const d = downsamplePoints(walk, 64);
    expect(d.length).toBeLessThanOrEqual(64);
    expect(d[0]).toEqual(walk[0]);
    expect(d[d.length - 1]).toEqual(walk[walk.length - 1]);
    for (let i = 1; i < d.length; i++) expect(d[i]!.time).toBeGreaterThan(d[i - 1]!.time);
  });

  it("keeps the extremes (a spike to a level survives a thumbnail)", () => {
    const d = downsamplePoints(walk, 64);
    expect(Math.max(...d.map((p) => p.price))).toBe(Math.max(...walk.map((p) => p.price)));
    expect(Math.min(...d.map((p) => p.price))).toBe(Math.min(...walk.map((p) => p.price)));
  });

  it("leaves short paths alone", () => {
    expect(downsamplePoints(walk.slice(0, 10), 64)).toEqual(walk.slice(0, 10));
  });
});

describe("recordedPath", () => {
  it("is entry, the closes strictly between entry and exit, then the exit", () => {
    const closes = [
      { time: T - 30, price: 1 },
      { time: T + 60, price: 61.2 },
      { time: T + 120, price: 61.5 },
      { time: T + 180, price: 99 },
    ];
    const p = recordedPath({ time: T, price: 61 }, { time: T + 150, price: 61.4 }, closes);
    expect(p).toEqual([
      { time: T, price: 61 },
      { time: T + 60, price: 61.2 },
      { time: T + 120, price: 61.5 },
      { time: T + 150, price: 61.4 },
    ]);
  });

  it("refuses an exit before the entry", () => {
    expect(recordedPath({ time: T, price: 1 }, { time: T - 1, price: 1 }, [])).toBeNull();
  });

  it("reads the route's pairs, dropping junk", () => {
    expect(pointsOf({ points: [[T, 61], [T + 60, Number.NaN], [T + 120, 0], [T + 180, 62]] })).toEqual([
      { time: T, price: 61 },
      { time: T + 180, price: 62 },
    ]);
  });

  it("asks for whole seconds around the bet's life", () => {
    expect(betWindow(1_000_500, 2_000_100)).toEqual({ from: 1000, to: 2001 });
    expect(betWindow(2_000, 1_000)).toBeNull();
  });
});
