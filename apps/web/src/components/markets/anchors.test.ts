import { describe, expect, it } from "vitest";
import { anchorFor, parseAnchors, questionsHold, resolveAnchors, serializeAnchors, utcDay } from "./anchors";

describe("today's anchors", () => {
  it("keeps a market's anchor while its questions still straddle the price", () => {
    expect(questionsHold(61.83, 61.4)).toBe(true);
    expect(anchorFor({ symbol: "SOL", mark: 61.4 }, { SOL: 61.83 })).toBe(61.83);
    // The price ran past a level ($57 floor of the closer pair): ask fresh questions from the mark.
    expect(questionsHold(61.83, 56.9)).toBe(false);
    expect(anchorFor({ symbol: "SOL", mark: 56.9 }, { SOL: 61.83 })).toBe(56.9);
    // Unknown market: anchored at its mark.
    expect(anchorFor({ symbol: "ETH", mark: 1500 }, { SOL: 61.83 })).toBe(1500);
  });

  it("resolves new and stale anchors, returning the same object when nothing changes", () => {
    const a = { SOL: 61.83 };
    expect(resolveAnchors([{ symbol: "SOL", mark: 62 }], a)).toBe(a);
    expect(resolveAnchors([{ symbol: "SOL", mark: 62 }, { symbol: "BTC", mark: 90000 }], a)).toEqual({ SOL: 61.83, BTC: 90000 });
    const again = resolveAnchors([{ symbol: "BTC", mark: 90000 }], { BTC: 90000 });
    expect(resolveAnchors([{ symbol: "BTC", mark: 90000 }], again)).toBe(again);
  });

  it("round-trips the cookie and drops other days or junk", () => {
    const day = utcDay(Date.UTC(2026, 11, 7, 12));
    expect(day).toBe("2026-12-07");
    const raw = serializeAnchors({ SOL: 61.83, BTC: 90000 }, day);
    expect(parseAnchors(raw, day)).toEqual({ SOL: 61.83, BTC: 90000 });
    expect(parseAnchors(decodeURIComponent(raw), day)).toEqual({ SOL: 61.83, BTC: 90000 });
    expect(parseAnchors(raw, "2026-12-08")).toEqual({});
    expect(parseAnchors("%7Bnope", day)).toEqual({});
    expect(parseAnchors(encodeURIComponent(JSON.stringify({ d: day, a: { "<x>": 1, SOL: -1, ETH: "2" } })), day)).toEqual({});
  });
});
