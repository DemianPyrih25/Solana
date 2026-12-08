import { describe, expect, it } from "vitest";
import { createFixtureReader, FIXTURE_NOW_MS } from "./__fixtures__/reader";
import candlesSOL from "./__fixtures__/phoenix/candles-SOL.json";
import {
  createMarketService,
  deriveParams,
  fundingFrom,
  lotFrom,
  markClose,
  normalizeFee,
  sigmaFromHourlyCloses,
  tickUsdFrom,
} from "./markets";
import type { ExchangeMarketConfig } from "./phoenix/types";
import markets from "./__fixtures__/phoenix/markets.json";

const cfg = (s: string) => (markets as unknown as ExchangeMarketConfig[]).find((m) => m.symbol === s)!;

describe("market parameter derivation (PLAN §4.1)", () => {
  it("converts Phoenix tick/lot units to USD and base units", () => {
    expect(tickUsdFrom(100, 2)).toBe(0.01);
    expect(tickUsdFrom(100, 3)).toBe(0.1);
    expect(tickUsdFrom(100, 4)).toBe(1);
    expect(lotFrom(2)).toBe(0.01);
    expect(lotFrom(4)).toBe(0.0001);
  });

  it("treats takerFee as a fraction, and a percent-looking value as percent", () => {
    expect(normalizeFee(0.00035)).toBe(0.00035);
    expect(normalizeFee(0.035)).toBeCloseTo(0.00035, 10);
  });

  it("derives SOL / ETH / BTC exactly as PLAN §4.1 lists them", () => {
    const sol = deriveParams(cfg("SOL"), "SOL");
    expect(sol).toMatchObject({ tickUsd: 0.01, lot: 0.01, maxLeverage: 25, maintenance: 0.02, takerFee: 0.00035 });
    expect(sol.feePerSide).toBeCloseTo(0.00085, 12);
    const eth = deriveParams(cfg("ETH"), "ETH");
    expect(eth).toMatchObject({ tickUsd: 0.1, lot: 0.001, maxLeverage: 25, maintenance: 0.02 });
    const btc = deriveParams(cfg("BTC"), "BTC");
    expect(btc).toMatchObject({ tickUsd: 1, lot: 0.0001, maxLeverage: 40, maintenance: 0.0125 });
    expect(btc.tier1MaxLots).toBeGreaterThan(0);
    expect(btc.oiCapLots).toBe(Number(cfg("BTC").openInterestCapBaseLots));
  });

  it("σ from 30 d of 1h mark closes ≈ 4.6 %/day for SOL", () => {
    const closes = candlesSOL.map(markClose);
    expect(closes).toHaveLength(720);
    expect(sigmaFromHourlyCloses(closes)).toBeCloseTo(0.04632, 4);
    expect(sigmaFromHourlyCloses([1])).toBeNaN();
  });

  it("funding: φ from the latest hourly rate, 7-day max, stressed floor 0.1 %/day", () => {
    const pts = [
      { timestamp: 1000, fundingRatePercentage: "0.0035" },
      { timestamp: 1000 + 3600, fundingRatePercentage: "-0.0010" },
      { timestamp: "1970-01-01T02:16:40Z", fundingRatePercentage: "0.00125" }, // ISO form (spec)
    ];
    const f = fundingFrom(pts, 3600, 10_000);
    expect(f.fundingRatePct).toBeCloseTo(0.00125, 10);
    expect(f.fundingDay).toBeCloseTo(0.0003, 10);
    expect(f.funding7dMaxDay).toBeCloseTo(0.00084, 10);
    expect(f.fundingStressDay).toBe(0.001);
    const spike = fundingFrom([{ timestamp: 10_000, fundingRatePercentage: "0.01" }], 3600, 10_000);
    expect(spike.fundingStressDay).toBeCloseTo(0.0024, 10);
  });
});

describe("market service (fixture reader)", () => {
  it("builds a snapshot and caches Phoenix calls", async () => {
    let now = FIXTURE_NOW_MS;
    const reader = createFixtureReader();
    const svc = createMarketService(reader, () => now);
    const s = await svc.snapshot("sol");
    expect(s.params.symbol).toBe("SOL");
    expect(s.mark.price).toBe(61.06);
    expect(s.tradable).toBe(true);
    expect(s.stats.sigmaDay).toBeCloseTo(0.0463, 3);
    expect(s.stats.fundingDay).toBeCloseTo((0.00132 / 100) * 24, 10);
    expect(s.stats.funding7dMaxDay).toBeCloseTo((0.003474 / 100) * 24, 10);
    expect(s.stats.closes24h).toHaveLength(25);

    const before = reader.calls.length;
    await svc.snapshot("SOL");
    expect(reader.calls.length).toBe(before); // all cached

    now += 3_000; // mark TTL 2 s expired, config/stats still fresh
    await svc.snapshot("SOL");
    expect(reader.calls.slice(before)).toEqual(["markPrice:SOL"]);
  });

  it("rejects symbols outside the MVP list with 404", async () => {
    const svc = createMarketService(createFixtureReader(), () => FIXTURE_NOW_MS);
    await expect(svc.snapshot("DOGE")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("marks a paused market as not tradable", async () => {
    const reader = createFixtureReader({ patchMarket: (m) => (m.symbol === "ETH" ? { ...m, marketStatus: "paused" } : m) });
    const svc = createMarketService(reader, () => FIXTURE_NOW_MS);
    expect((await svc.snapshot("ETH")).tradable).toBe(false);
    expect((await svc.snapshot("SOL")).tradable).toBe(true);
  });
});
