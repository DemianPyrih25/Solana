import { describe, expect, it } from "vitest";
import type { MarketSummary } from "@/lib/api/types";
import {
  changeTone,
  countWord,
  fieldLevel,
  greeting,
  ifWrongText,
  levelRange,
  popularLevels,
  questionRows,
  quoteKey,
  rungLevels,
  sameLevels,
  usefulFilters,
  visibleMarkets,
} from "./market-utils";

const m = (symbol: string, mark: number, change24h = 0): MarketSummary => ({
  symbol,
  name: symbol,
  mark,
  change24h,
  status: "active",
  tick: 0.01,
  lot: 0.01,
  niceStep: 0.1,
  closes: [mark],
});

describe("markets helpers", () => {
  it("frames the featured chart like the mockup ($70/$58 → $50…$76)", () => {
    const r = levelRange([60, 62], { upper: 70, lower: 58 });
    expect(r.hi).toBeCloseTo(76);
    expect(r.lo).toBeCloseTo(50);
    // Chart box 40…400 in a 440 px field: target band at 0.72, floor at 0.343 (the mockup's uniforms).
    expect(fieldLevel(70, r, { top: 40, height: 360 }, 440)).toBeCloseTo(0.7203, 3);
    expect(fieldLevel(58, r, { top: 40, height: 360 }, 440)).toBeCloseTo(0.3427, 3);
  });

  it("widens the range to fit prices outside the levels", () => {
    const r = levelRange([40, 90], { upper: 70, lower: 58 });
    expect(r.lo).toBeLessThan(40);
    expect(r.hi).toBeGreaterThan(90);
  });

  it("offers round level pairs around the mark", () => {
    const [near, wide] = popularLevels(61.83);
    expect(near).toEqual({ upper: 66, lower: 57 });
    expect(wide.lower).toBe(55);
    expect(rungLevels(61.83)).toEqual([
      { upper: 66, lower: 58 },
      { upper: 70, lower: 58 },
      { upper: 70, lower: 60 },
    ]);
  });

  it("filters majors, searches and sorts by name", () => {
    const list = [m("SOL", 61.83, 0.08), m("JUP", 0.21, 0.13), m("BTC", 46460, 0.04), m("ETH", 1439.9, 0.06)];
    expect(visibleMarkets(list, "majors", "", "name").map((x) => x.symbol)).toEqual(["BTC", "ETH", "SOL"]);
    expect(visibleMarkets(list, "all", "ju", "name").map((x) => x.symbol)).toEqual(["JUP"]);
    expect(visibleMarkets(list, "all", "", "move")[0]?.symbol).toBe("JUP");
  });

  it("words and greetings", () => {
    expect(countWord(3)).toBe("three");
    expect(countWord(12)).toBe("12");
    expect(greeting(20)).toBe("Good evening");
    expect(greeting(9)).toBe("Good morning");
    expect(greeting(null)).toBe("Welcome back");
  });

  it("groups the table by asset: a lead row, then closer and wider pairs when few markets are listed", () => {
    const three = [m("SOL", 61.83), m("BTC", 46460), m("ETH", 1439.9)];
    const rows = questionRows(three);
    expect(rows).toHaveLength(9);
    expect(rows.slice(0, 3).every((r) => r.market.symbol === "SOL")).toBe(true);
    expect(rows.filter((r) => r.lead).map((r) => r.market.symbol)).toEqual(["SOL", "BTC", "ETH"]);
    expect(rows.slice(0, 3).map((r) => r.kind)).toEqual(["headline", "closer", "wider"]);
    // At most one chip per grouped row, and never a pair that already has its own row.
    for (const r of rows) {
      if (!r.lead) expect(r.others.length).toBeLessThanOrEqual(1);
      const own = rows.filter((x) => x.market === r.market);
      expect(r.others.some((o) => own.some((x) => sameLevels(x.levels, o)))).toBe(false);
    }
    const eight = ["A", "B", "C", "D", "E", "F", "G", "H"].map((s) => m(s, 10));
    const one = questionRows(eight);
    expect(one).toHaveLength(8);
    expect(one.every((r) => r.lead && r.others.length > 0)).toBe(true);
  });

  it("asks today's questions from the anchor, not the live mark", () => {
    const sol = m("SOL", 62.4);
    const atAnchor = questionRows([sol], true, () => 61.83);
    expect(atAnchor[0]?.levels).toEqual({ upper: 70, lower: 58 });
    // Rungs come from the anchor too; any the live price crossed are dropped.
    expect(rungLevels(62.4, 61.83)).toEqual([
      { upper: 66, lower: 58 },
      { upper: 70, lower: 58 },
      { upper: 70, lower: 60 },
    ]);
    expect(rungLevels(65.9, 61.83).some((l) => l.upper === 66)).toBe(false);
  });

    it("hides filter tabs that would list the same as All, and trending re-sorts by move", () => {
    const three = [m("SOL", 61.83, 0.01), m("BTC", 46460, -0.05), m("ETH", 1439.9, 0.02)];
    expect(usefulFilters(three)).not.toContain("majors");
    expect(visibleMarkets(three, "trending", "", "name").map((x) => x.symbol)).toEqual(["BTC", "ETH"]);
  });

  it("colours a flat 24h move neutrally", () => {
    expect(changeTone(0)).toBe("text-ink-3");
    expect(changeTone(Number.NaN)).toBe("text-ink-3");
    expect(changeTone(0.02)).toBe("text-up-text");
    expect(changeTone(-0.02)).toBe("text-down-text");
  });

  it("keys a quote request the same way everywhere", () => {
    expect(quoteKey({ symbol: "SOL", direction: "up", upper: 70, lower: 58, stake: 10 })).toBe("SOL|up|70|58|10|");
  });

  it("writes If wrong as the net loss to the cent, with a true minus", () => {
    expect(ifWrongText(10, 0)).toBe("−$10.00");
    expect(ifWrongText(10, 0.16)).toBe("−$9.84");
    expect(ifWrongText(10, 3)).toBe("−$7.00");
    expect(ifWrongText(10, 12)).toBe("−$0.00");
  });
});
