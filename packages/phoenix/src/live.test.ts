/**
 * Opt-in smoke test against the real PUBLIC API (read-only GETs, ~8 requests).
 * Skipped unless PHOENIX_LIVE=1:
 *
 *   PHOENIX_LIVE=1 pnpm --filter @before/phoenix test -- live
 */
import { describe, expect, it } from "vitest";
import { createPhoenixClient, PHOENIX_API_BASE } from "./client";
import { isMvpSymbol, toMarketParams } from "./market-params";
import { fundingPerDay } from "./units";

const LIVE = process.env.PHOENIX_LIVE === "1";

describe.skipIf(!LIVE)("Phoenix public API (live)", () => {
  const client = createPhoenixClient({ timeoutMs: 15_000 });

  it("markets: SOL/ETH/BTC active with PLAN §4.1 parameters", async () => {
    const markets = (await client.getMarkets()).filter((m) => isMvpSymbol(m.symbol));
    expect(markets.map((m) => m.symbol).sort()).toEqual(["BTC", "ETH", "SOL"]);
    const p = Object.fromEntries(markets.map((m) => [m.symbol, toMarketParams(m)]));
    expect(p.SOL).toMatchObject({ tickUsd: 0.01, lotSize: 0.01, maxLeverage: 25, status: "active" });
    expect(p.ETH).toMatchObject({ tickUsd: 0.1, lotSize: 0.001, maxLeverage: 25 });
    expect(p.BTC).toMatchObject({ tickUsd: 1, lotSize: 0.0001, maxLeverage: 40 });
  });

  it("mark price, candles (1h, mark OHLC), funding", async () => {
    const mark = await client.getMarkPrice("SOL");
    expect(mark).toBeGreaterThan(0);

    const candles = await client.getCandles("SOL", { timeframe: "1h", limit: 3 });
    expect(candles).toHaveLength(3);
    expect(candles[2]!.time).toBeGreaterThan(candles[0]!.time);
    expect(candles[2]!.markClose).toBeGreaterThan(0);

    const rates = await client.getFundingRates("SOL", { limit: 3 });
    expect(rates.rates.length).toBeGreaterThan(0);
    expect(Math.abs(fundingPerDay(rates.rates[0]!.fundingRatePercentage))).toBeLessThan(0.1);
  });

  it("rejects unsupported candle timeframes with 400", async () => {
    await expect(client.getCandles("SOL", { timeframe: "1w" as never, limit: 1 })).rejects.toMatchObject({ status: 400 });
  });

  it("sends CORS headers for browser use", async () => {
    const res = await fetch(`${PHOENIX_API_BASE}/v1/market/SOL/mark-price`, {
      headers: { origin: "https://before.example" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });
});
