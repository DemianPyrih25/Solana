import { describe, expect, it } from "vitest";
import { ago, decimalsForTick, duration, level, pct, pctSigned, price, shortAddress, usd, usdShort, usdSigned } from "./format";

describe("format", () => {
  it("money", () => {
    expect(usd(21.789)).toBe("$21.79");
    expect(usdSigned(11.79)).toBe("+$11.79");
    expect(usdSigned(-6.42)).toBe("−$6.42");
    expect(usdSigned(0)).toBe("$0.00");
    expect(usdSigned(-0.001)).toBe("$0.00");
    expect(usdSigned(0.004)).toBe("$0.00");
    expect(usdShort(10)).toBe("$10");
    expect(usdShort(10.5)).toBe("$10.50");
  });

  it("prices at market precision", () => {
    expect(decimalsForTick(0.01)).toBe(2);
    expect(decimalsForTick(0.1)).toBe(1);
    expect(decimalsForTick(1)).toBe(0);
    expect(price(61.834)).toBe("$61.83");
    expect(price(46460.4, 1)).toBe("$46,460");
    expect(price(1439.9, 0.1)).toBe("$1,439.90");
  });

  it("levels as people say them", () => {
    expect(level(70)).toBe("$70");
    expect(level(58.5)).toBe("$58.50");
    expect(level(1600)).toBe("$1,600");
    expect(level(50000)).toBe("$50k");
    expect(level(47500)).toBe("$47.5k");
    expect(level(47510)).toBe("$47,510");
  });

  it("percent, duration, address, time", () => {
    expect(pct(0.336)).toBe("33.6%");
    expect(pctSigned(0.129)).toBe("+12.9%");
    expect(pctSigned(-0.065)).toBe("−6.5%");
    expect(duration(0.9)).toBe("~22 h");
    expect(duration(2.8)).toBe("~2.8 days");
    expect(duration(21)).toBe("~3 weeks");
    expect(duration(0)).toBe("—");
    expect(shortAddress("7xKpQ1111111111111113fA9")).toBe("7xKp…3fA9");
    const now = Date.parse("2026-12-06T17:00:00Z");
    expect(ago("2026-12-06T16:59:48Z", now)).toBe("12s ago");
    expect(ago("2026-12-06T15:00:00Z", now)).toBe("2h ago");
    expect(ago("2026-12-05T10:00:00Z", now)).toBe("Dec 5");
  });
});
