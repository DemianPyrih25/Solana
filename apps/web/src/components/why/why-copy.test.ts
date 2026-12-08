import { describe, expect, it } from "vitest";
import { outcomeCopy } from "@/lib/outcomes";
import { closerCopy, footerAmounts, matchText, matchTolerance, ratioText, runMatches } from "./why-copy";

const first = (...v: string[]) => v[0]!;

describe("why-copy: step 2 ratios", () => {
  it("shows one decimal, never rounded to halves", () => {
    expect(ratioText(2.42)).toBe("2.4×");
    expect(ratioText(2.46)).toBe("2.5×");
    expect(ratioText(2)).toBe("2.0×");
    expect(ratioText(1.37)).toBe("1.4×");
    expect(ratioText(12.4)).toBe("12×");
  });

  it("distance ratio from the real distances; frequency ratio only once the run has landed", () => {
    // SOL $59.20, target $67 (a = 7.80), floor $56 (b = 3.20): the floor is 2.44× closer.
    const base = { symbol: "SOL", target: "$67", other: "$56", a: 7.8, b: 3.2, targetCount: 0, otherCount: 0 };
    const running = closerCopy({ ...base, targetCount: 120, otherCount: 400, done: false }, first);
    expect(running.distanceRatio).toBeCloseTo(7.8 / 3.2, 9);
    expect(running.frequencyRatio).toBeNull();
    expect(running.sentence).toBe("$56 is 2.4× closer than $67, so SOL touches it first more often.");
    expect(running.short).toBe("$56 is 2.4× closer, so it wins more often.");

    const done = closerCopy({ ...base, targetCount: 303, otherCount: 697, done: true }, first);
    expect(done.frequencyRatio).toBeCloseTo(697 / 303, 9);
    expect(done.sentence).toBe("$56 is 2.4× closer than $67, so SOL touches it first about 2.3× as often: 697 vs 303.");
    expect(done.short).toBe("$56 is 2.4× closer, so it wins about 2.3× as often.");

    // Another run, another split: the frequency ratio follows the counts.
    expect(closerCopy({ ...base, targetCount: 280, otherCount: 720, done: true }, first).sentence).toContain("about 2.6× as often: 720 vs 280.");
  });

  it("falls back to shorter phone wordings, then lets the long one wrap", () => {
    const i = { symbol: "SOL", target: "$67", other: "$56", a: 7.8, b: 3.2, targetCount: 303, otherCount: 697, done: true };
    expect(closerCopy(i, (...v) => v[1]!).short).toBe("$56 is 2.4× closer: it wins about 2.3× as often.");
    expect(closerCopy(i, () => null).short).toBe("$56 is 2.4× closer, so it wins about 2.3× as often.");
  });

  it("near-equal distances read as about the same", () => {
    const c = closerCopy({ symbol: "SOL", target: "$70", other: "$58", a: 6, b: 6, targetCount: 503, otherCount: 497, done: true }, first);
    expect(c.sentence).toContain("about the same distance");
  });
});

describe("why-copy: settled note", () => {
  it("matches within two Monte Carlo standard errors (≈ 2.9 pt at 29 %, 1,000 paths)", () => {
    expect(matchTolerance(0.286, 1000)).toBeCloseTo(2 * Math.sqrt((0.286 * 0.714) / 1000), 9);
    expect(runMatches(0.303, 0.286, 1000)).toBe(true);
    expect(runMatches(0.32, 0.286, 1000)).toBe(false);
    expect(matchText(0.303, 0.286, 1000)).toBe("Simulated 30.3% · matches the formula");
    expect(matchText(0.32, 0.286, 1000)).toBe("Simulated 32.0% · formula 28.6%");
  });
});

describe("why-copy: footer amounts", () => {
  it("are the bet ticket's numbers for the same stake (profit / loss, then get back)", () => {
    const o = { getBackIfTarget: 22.98, getBackIfStop: 4.03 };
    const f = footerAmounts(10, o)!;
    expect(f).toEqual({ right: "+$12.98", wrong: "−$5.97", backRight: "$22.98", backWrong: "$4.03" });
    const ticket = outcomeCopy(10, o);
    expect([f.right, f.wrong, f.backRight, f.backWrong]).toEqual([ticket.right, ticket.wrong, ticket.backRight, ticket.backWrong]);
    expect(footerAmounts(10, undefined)).toBeUndefined();
  });
});
