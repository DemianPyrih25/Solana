import { describe, expect, it } from "vitest";
import { clearTicks, noteX, nowLabelCutoff } from "./labels";

describe("clearTicks", () => {
  // 1 USD = 10 px, price 100 at y 0.
  const yOf = (p: number) => (100 - p) * 10;

  it("blanks tick labels inside a keep-out band and keeps the rest", () => {
    const prices = [98, 96, 94, 92, 90];
    const labels = prices.map((p) => `$${p}`);
    // The price tag at $95.5 (y 45) keeps ±20 px clear: $96 (y 40) and $94 (y 60) go, $98 (y 20) stays.
    expect(clearTicks(prices, labels, yOf, [{ y: 45, r: 20 }])).toEqual(["$98", "", "", "$92", "$90"]);
  });

  it("handles several keep-outs and unknown coordinates", () => {
    const prices = [98, 90];
    expect(clearTicks(prices, ["a", "b"], yOf, [{ y: 20, r: 5 }, { y: 100, r: 5 }])).toEqual(["", ""]);
    expect(clearTicks(prices, ["a", "b"], () => null, [{ y: 20, r: 500 }])).toEqual(["a", "b"]);
    expect(clearTicks(prices, ["a", "b"], yOf, [])).toEqual(["a", "b"]);
  });
});

describe("nowLabelCutoff", () => {
  const times = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((time) => ({ time }));

  it("hides the labels of bars closer than clearPx to the last bar", () => {
    // 10 px per bar, 34 px clear: bars 9, 8, 7, 6 (0–30 px away) are too close, bar 5 (40 px) is fine.
    expect(nowLabelCutoff(times, 10, 34)).toBe(6);
    // Exactly clearPx away is fine.
    expect(nowLabelCutoff(times, 10, 30)).toBe(7);
  });

  it("only the last bar when bars are wide, everything when they are packed", () => {
    expect(nowLabelCutoff(times, 50, 34)).toBe(9);
    expect(nowLabelCutoff(times, 1, 34)).toBe(0);
  });

  it("is Infinity without bars or spacing", () => {
    expect(nowLabelCutoff([], 10, 34)).toBe(Infinity);
    expect(nowLabelCutoff(times, 0, 34)).toBe(Infinity);
  });
});

describe("noteX", () => {
  it("sits gap px right of now when it fits", () => {
    expect(noteX(500, 1000, 250)).toBe(516);
  });

  it("slides left to end margin px inside the plot", () => {
    // 1000 − 10 − 250 = 740 < 730 + 16.
    expect(noteX(730, 1000, 250)).toBe(740);
    expect(noteX(730, 1000, 250)! + 250).toBe(990);
  });

  it("is hidden when it cannot fit right of now", () => {
    expect(noteX(800, 1000, 250)).toBeNull();
    expect(noteX(500, 1000, 0)).toBeNull();
  });

  it("may slide left of now down to minX (right-aligned before the price scale)", () => {
    // 1000 − 10 − 290 = 700, left of now (760) but right of minX.
    expect(noteX(760, 1000, 290, { minX: 32 })).toBe(700);
    expect(noteX(760, 1000, 990, { minX: 32 })).toBeNull();
  });
});
