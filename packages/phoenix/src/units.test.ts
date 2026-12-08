import { describe, expect, it } from "vitest";
import { loadFixture } from "../test/helpers";
import { isMvpSymbol, toMarketParams } from "./market-params";
import type { ExchangeMarketConfig, FundingRatePoint } from "./types";
import {
  fundingPerDay,
  marketUnits,
  maxAbsFundingPerDay,
  parseDecimal,
  priceToTicks,
  ticksToPrice,
  toEpochMs,
  usdToNativeUsdc,
} from "./units";

const markets = loadFixture<ExchangeMarketConfig[]>("markets.json");
const bySymbol = (s: string) => {
  const m = markets.find((x) => x.symbol === s);
  if (!m) throw new Error(`fixture missing ${s}`);
  return m;
};

describe("marketUnits (PLAN §4.1 tick, lot)", () => {
  it.each([
    ["SOL", 0.01, 0.01],
    ["ETH", 0.1, 0.001],
    ["BTC", 1, 0.0001],
  ])("%s tick $%s, lot %s", (symbol, tickUsd, lotSize) => {
    expect(marketUnits(bySymbol(symbol))).toEqual({ tickUsd, lotSize });
  });
});

describe("toMarketParams", () => {
  it.each([
    ["SOL", 25, 0.02],
    ["ETH", 25, 0.02],
    ["BTC", 40, 0.0125],
  ])("%s Lmax %s, maintenance m = %s", (symbol, lmax, m) => {
    const p = toMarketParams(bySymbol(symbol));
    expect(p.maxLeverage).toBe(lmax);
    expect(p.maintenanceFraction).toBeCloseTo(m, 12);
    expect(p.takerFee).toBe(0.00035);
    expect(p.fundingIntervalSeconds).toBe(3600);
    expect(p.openInterestCapBaseLots).toBeTypeOf("bigint");
    expect(p.status).toBe("active");
  });

  it("converts the funding cap to a fraction per day", () => {
    const sol = bySymbol("SOL");
    const p = toMarketParams(sol);
    expect(p.maxFundingPerDay).toBeCloseTo((sol.maxFundingRatePerIntervalPercentage! / 100) * 24, 12);
  });

  it("rejects a market without tiers", () => {
    expect(() => toMarketParams({ ...bySymbol("SOL"), leverageTiers: [] })).toThrow(/no leverage tiers/);
  });

  it("knows the MVP symbols", () => {
    expect(isMvpSymbol("SOL")).toBe(true);
    expect(isMvpSymbol("SOL-PERP")).toBe(false);
  });
});

describe("price ⇄ ticks", () => {
  it("snaps with the requested rounding and survives float noise", () => {
    expect(priceToTicks(70, 0.01)).toBe(7000);
    expect(priceToTicks(61.000000000001, 0.01, "ceil")).toBe(6100);
    expect(priceToTicks(56.315, 0.01, "floor")).toBe(5631);
    expect(priceToTicks(56.311, 0.01, "ceil")).toBe(5632);
    expect(priceToTicks(46_400.4, 1)).toBe(46_400);
    expect(ticksToPrice(5631, 0.01)).toBe(56.31);
    expect(ticksToPrice("14369", 0.1)).toBe(1436.9);
  });

  it("rejects non-positive prices", () => {
    expect(() => priceToTicks(0, 0.01)).toThrow(RangeError);
    expect(() => priceToTicks(Number.NaN, 0.01)).toThrow(RangeError);
  });

  it("converts USD to native USDC (6 decimals)", () => {
    expect(usdToNativeUsdc(10)).toBe(10_000_000);
    expect(usdToNativeUsdc(0.1 + 0.2)).toBe(300_000);
    expect(usdToNativeUsdc(5.0000009)).toBe(5_000_000);
  });
});

describe("funding (PLAN §4.1 φ)", () => {
  it("φ = rate% / 100 × 24 for hourly intervals", () => {
    expect(fundingPerDay("0.00125", 3600)).toBeCloseTo(0.0003, 12); // ≈ 0.03 %/day
    expect(fundingPerDay(-0.0035, 3600)).toBeCloseTo(-0.00084, 12);
  });

  it("takes the max |φ| over a window", () => {
    const pts: FundingRatePoint[] = [
      { timestamp: 1, fundingRatePercentage: "0.001" },
      { timestamp: 2, fundingRatePercentage: "-0.0035" },
    ];
    expect(maxAbsFundingPerDay(pts)).toBeCloseTo(0.00084, 12);
    expect(maxAbsFundingPerDay(loadFixture<{ rates: FundingRatePoint[] }>("funding-rates-SOL.json").rates)).toBeGreaterThan(0);
  });
});

describe("parsing helpers", () => {
  it("parseDecimal rejects garbage", () => {
    expect(parseDecimal("61.03")).toBe(61.03);
    expect(() => parseDecimal("abc")).toThrow(TypeError);
  });

  it("toEpochMs handles seconds, ms, numeric strings and ISO", () => {
    expect(toEpochMs(1796598000)).toBe(1796598000000);
    expect(toEpochMs(1796598000000)).toBe(1796598000000);
    expect(toEpochMs("1796598403000")).toBe(1796598403000);
    expect(toEpochMs("2026-12-06T23:00:00Z")).toBe(Date.UTC(2026, 11, 6, 23));
    expect(() => toEpochMs("yesterday")).toThrow(TypeError);
  });
});
