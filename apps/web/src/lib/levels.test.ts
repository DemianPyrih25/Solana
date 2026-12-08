import { describe, expect, it } from "vitest";
import { chance, constrainLevel, directionFromUrl, distances, headlineLevels, levelIssues, levelsFromUrl, plausibleUrlLevels, stakeFromUrl, matchPreset, PRESETS, presetLevels, sameDistanceHref, sameDistanceLevels, snap } from "./levels";

describe("chance (PLAN §4.2)", () => {
  it("is (P0 − L)/(U − L) up first and the complement down first", () => {
    // §4.8 example A: SOL $62.03, $70 / $58 → 33.6 % up first, 66.4 % down first.
    expect(chance(62.03, { upper: 70, lower: 58 }, "up")).toBeCloseTo(0.336, 3);
    expect(chance(62.03, { upper: 70, lower: 58 }, "down")).toBeCloseTo(0.664, 3);
  });

  it("matches the design's canonical example (SOL $61.83 → 31.9 %)", () => {
    expect(chance(61.83, { upper: 70, lower: 58 }, "up")).toBeCloseTo(0.319, 3);
  });

  it("is NaN when the mark is outside the levels", () => {
    expect(chance(71, { upper: 70, lower: 58 }, "up")).toBeNaN();
    expect(chance(58, { upper: 70, lower: 58 }, "up")).toBeNaN();
  });

  it("gives distances a and b", () => {
    const d = distances(62.03, { upper: 70, lower: 58 });
    expect(d.a).toBeCloseTo(0.1285, 4);
    expect(d.b).toBeCloseTo(0.065, 4);
  });
});

describe("snapping and presets", () => {
  it("snaps without float noise", () => {
    expect(snap(62.03 * 1.1, 0.1)).toBe(68.2);
    expect(snap(1436.9 * 0.95, 1)).toBe(1365);
    expect(snap(0.1 + 0.2, 0.1)).toBe(0.3);
  });

  it("builds preset levels whose chance matches the preset name", () => {
    const step = 0.01;
    const coin = PRESETS.find((p) => p.id === "coin-flip");
    const third = PRESETS.find((p) => p.id === "one-in-3");
    if (!coin || !third) throw new Error("presets missing");
    expect(chance(62.03, presetLevels(62.03, coin, "up", step), "up")).toBeCloseTo(0.5, 2);
    expect(chance(62.03, presetLevels(62.03, third, "up", step), "up")).toBeCloseTo(1 / 3, 2);
    // Down first mirrors: the target is below.
    const down = presetLevels(62.03, third, "down", step);
    expect(down.lower).toBeLessThan(down.upper);
    expect(chance(62.03, down, "down")).toBeCloseTo(1 / 3, 2);
  });

  it("recognises preset levels", () => {
    const quick = PRESETS.find((p) => p.id === "quick");
    if (!quick) throw new Error("preset missing");
    expect(matchPreset(62.03, presetLevels(62.03, quick, "up", 0.1), "up", 0.1)?.id).toBe("quick");
    expect(matchPreset(62.03, { upper: 70, lower: 58 }, "up", 0.1)).toBeUndefined();
  });

  it("picks round headline levels", () => {
    expect(headlineLevels(61.83)).toEqual({ upper: 70, lower: 58 });
    expect(headlineLevels(1439.9).lower).toBe(1350);
    expect(headlineLevels(46_460).lower).toBe(44_000);
  });
});

describe("guards", () => {
  it("keeps dragged levels on their side, 0.5 %–50 % away", () => {
    expect(constrainLevel("upper", 50, 62.03, 0.1)).toBe(62.4);
    expect(constrainLevel("upper", 200, 62.03, 0.1)).toBe(93);
    expect(constrainLevel("lower", 70, 62.03, 0.1)).toBe(61.7);
    expect(constrainLevel("lower", 1, 62.03, 0.1)).toBe(31.1);
    expect(constrainLevel("upper", 70.04, 62.03, 0.1)).toBe(70);
  });

  it("explains crossed, too-close and too-far levels", () => {
    expect(levelIssues("SOL", 62, { upper: 61, lower: 58 })[0]?.kind).toBe("crossed");
    expect(levelIssues("SOL", 62, { upper: 62.1, lower: 58 }).map((i) => i.kind)).toEqual(["too-close"]);
    expect(levelIssues("SOL", 62, { upper: 100, lower: 58 }).map((i) => i.kind)).toEqual(["too-far"]);
    expect(levelIssues("SOL", 62, { upper: 70, lower: 58 })).toEqual([]);
  });
});

describe("sameDistanceLevels (Bet again: same distances, today's price)", () => {
  it("keeps the % distances from entry, moved to today's mark, on the tick", () => {
    // +13.5 % / −6.5 % from $60 → the same from $64.20, snapped to $0.01.
    const l = sameDistanceLevels(60, 68.1, 56.1, 64.2, 0.01);
    expect(l).toEqual({ upper: 72.87, lower: 60.03, above: expect.closeTo(0.135, 9), below: expect.closeTo(0.065, 9) });
    // BTC on a $0.1 tick.
    expect(sameDistanceLevels(46949, 53000, 44000, 46997.6, 0.1)).toMatchObject({ upper: 53054.9, lower: 44045.5 });
  });

  it("is the same bet when the price hasn't moved", () => {
    expect(sameDistanceLevels(61.83, 70, 58, 61.83, 0.01)).toMatchObject({ upper: 70, lower: 58 });
  });

  it("always straddles the mark", () => {
    for (const mark of [60.01, 60.49, 60.5, 61.99]) {
      const l = sameDistanceLevels(60, 60.003, 59.998, mark, 0.01);
      expect(l.upper).toBeGreaterThan(mark);
      expect(l.lower).toBeLessThan(mark);
    }
  });
});

describe("sameDistanceHref (Bet again link)", () => {
  const bet = { symbol: "SOL", direction: "up" as const, upper: 68.1, lower: 56.1, entryPrice: 60 };
  it("passes the shifted levels in the market screen's query", () => {
    expect(sameDistanceHref(bet, 64.2, 0.01, 10)).toBe("/m/SOL?u=72.87&l=60.03&d=up&s=10");
  });
  it("never sends the old levels when today's price or the entry is unknown", () => {
    expect(sameDistanceHref(bet, undefined, 0.01, 10)).toBe("/m/SOL?d=up&s=10");
    expect(sameDistanceHref({ ...bet, entryPrice: null }, 64.2, 0.01, 12.4)).toBe("/m/SOL?d=up&s=12");
  });
});

describe("URL state (?u=&l=&d=&s=)", () => {
  it("levelsFromUrl: only finite levels that straddle the mark and pass levelIssues", () => {
    expect(levelsFromUrl("70", "58", "SOL", 62, 0.01)).toEqual({ upper: 70, lower: 58 });
    expect(levelsFromUrl("70.004", "58.001", "SOL", 62, 0.01)).toEqual({ upper: 70, lower: 58 });
    for (const [u, l] of [
      ["Infinity", "1e-300"],
      ["70", "1e-300"],
      ["NaN", "58"],
      ["", "58"],
      [null, "58"],
      ["70", "0"],
      ["70", "-5"],
      ["60", "58"], // upper below the mark
      ["70", "63"], // lower above the mark
      ["62.1", "58"], // too close (< 0.5 %)
      ["100", "58"], // too far (> 50 %)
      ["1e308", "58"],
    ] as const) {
      expect(levelsFromUrl(u, l, "SOL", 62, 0.01), `${u} ${l}`).toBeNull();
    }
    expect(levelsFromUrl("70", "58", "SOL", Number.NaN, 0.01)).toBeNull();
  });

  it("plausibleUrlLevels: finite, ordered, within the band's widest ratio", () => {
    expect(plausibleUrlLevels("70", "58")).toEqual({ upper: 70, lower: 58 });
    expect(plausibleUrlLevels("Infinity", "1e-300")).toBeNull();
    expect(plausibleUrlLevels("70", "1e-300")).toBeNull();
    expect(plausibleUrlLevels("58", "70")).toBeNull();
    expect(plausibleUrlLevels("abc", "58")).toBeNull();
  });

  it("stakeFromUrl and directionFromUrl", () => {
    expect(stakeFromUrl("25", 5, 100, 10)).toBe(25);
    expect(stakeFromUrl("12.345", 5, 100, 10)).toBe(12.35);
    for (const s of ["Infinity", "NaN", "", null, "4.99", "101", "1e9", "-1"]) expect(stakeFromUrl(s, 5, 100, 10), String(s)).toBe(10);
    expect(directionFromUrl("down")).toBe("down");
    for (const d of ["up", "DOWN", "", null, "sideways"]) expect(directionFromUrl(d)).toBe("up");
  });
});
