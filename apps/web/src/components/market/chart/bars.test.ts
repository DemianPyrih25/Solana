import { describe, expect, it } from "vitest";
import { liveBar, toBars } from "./bars";
import { canvasColor } from "./colors";

const c = (time: number, close: number) => ({ time, open: close - 1, high: close + 2, low: close - 2, close });

describe("toBars", () => {
  it("shifts times and keeps OHLC", () => {
    expect(toBars([c(60, 10)], 3600)).toEqual([{ time: 3660, open: 9, high: 12, low: 8, close: 10 }]);
  });
  it("drops duplicate and out-of-order candles", () => {
    expect(toBars([c(60, 10), c(60, 11), c(30, 12), c(120, 13)], 0).map((b) => b.time)).toEqual([60, 120]);
  });
});

describe("liveBar", () => {
  const last = { time: 600, open: 10, high: 12, low: 9, close: 11 };

  it("updates the current bar's close, high and low", () => {
    expect(liveBar(last, 13, 610, 60, 0)).toEqual({ bar: { time: 600, open: 10, high: 13, low: 9, close: 13 }, append: false });
    expect(liveBar(last, 8, 610, 60, 0)?.bar).toEqual({ time: 600, open: 10, high: 12, low: 8, close: 8 });
  });

  it("opens the next bar from the last close when the period rolls over", () => {
    expect(liveBar(last, 12, 665, 60, 0)).toEqual({ bar: { time: 660, open: 11, high: 12, low: 11, close: 12 }, append: true });
  });

  it("respects the local-time shift", () => {
    const shifted = { ...last, time: 600 + 3600 };
    expect(liveBar(shifted, 12, 665, 60, 3600)?.bar.time).toBe(660 + 3600);
  });

  it("leaves stale data and bad prices alone", () => {
    expect(liveBar(last, 12, 600 + 60 * 10, 60, 0)).toBeNull();
    expect(liveBar(last, 0, 610, 60, 0)).toBeNull();
    expect(liveBar(last, Number.NaN, 610, 60, 0)).toBeNull();
  });
});

describe("canvasColor", () => {
  it("turns hex tokens into rgba()", () => {
    expect(canvasColor("#4E7A5D")).toBe("rgba(78, 122, 93, 1)");
    expect(canvasColor(" #16161526 ")).toBe("rgba(22, 22, 21, 0.149)");
    expect(canvasColor("#fff")).toBe("rgba(255, 255, 255, 1)");
  });
  it("passes other colours through", () => {
    expect(canvasColor("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
  });
});
