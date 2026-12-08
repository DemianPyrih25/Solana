import { describe, expect, it } from "vitest";
import { chance, constrainLevel, distances, headlineLevels, levelIssues, matchPreset, PRESETS, presetLevels, sameShapeLevels, snap } from "./levels";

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

describe("sameShapeLevels (bet again on the same levels)", () => {
  it("moves the shape to today's mark on round levels", () => {
    // Cash-out case: BTC $53,000 / $44,000 entered at $46,949, today $46,997.6 → $53,000 / $44,000, not $53,058 / $44,058.
    expect(sameShapeLevels(46949, 53000, 44000, 46997.6, 0.1)).toEqual({ upper: 53000, lower: 44000 });
    // SOL $70 / $58 from $61.83, today $64.20 → $72 / $60 on the $1 grid (+$8 / −$4).
    expect(sameShapeLevels(61.83, 70, 58, 64.2, 0.01)).toEqual({ upper: 72, lower: 60 });
  });

  it("always straddles the mark", () => {
    for (const mark of [60.01, 60.49, 60.5, 61.99]) {
      const l = sameShapeLevels(60, 60.3, 59.8, mark, 0.01);
      expect(l.upper).toBeGreaterThan(mark);
      expect(l.lower).toBeLessThan(mark);
    }
  });
});
