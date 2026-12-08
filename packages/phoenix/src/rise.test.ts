/**
 * PLAN §8.1 T9 (runtime part): `@ellipsis-labs/rise@0.13.0` declares engines {bun >=1.4.4};
 * check it imports under Node and agrees with our tick/lot math. No network, no keys.
 */
import { describe, expect, it } from "vitest";
import { loadFixture } from "../test/helpers";
import type { ExchangeMarketConfig } from "./types";
import { marketUnits, priceToTicks } from "./units";

const markets = loadFixture<ExchangeMarketConfig[]>("markets.json");

describe("@ellipsis-labs/rise 0.13.0 under Node", () => {
  it("imports dynamically and exposes the helpers PLAN §7.3 relies on", async () => {
    const rise = await import("@ellipsis-labs/rise");
    expect(typeof rise.createPhoenixClient).toBe("function");
    expect(typeof rise.buildPlaceMarketOrderFlow).toBe("function");
    expect(typeof rise.priceUsdToTicksWithMarketParams).toBe("function");
    expect(typeof rise.flight.wrapInstructionWithFlight).toBe("function");
    expect(rise.MarginType).toEqual({ Isolated: "isolated", Cross: "cross" });
  }, 30_000);

  it("agrees with marketUnits/priceToTicks for SOL, ETH, BTC", async () => {
    const rise = await import("@ellipsis-labs/rise");
    const prices: Record<string, number> = { SOL: 62.03, ETH: 1436.9, BTC: 46_400 };
    for (const m of markets) {
      const params = { tickSize: m.tickSize, baseLotsDecimals: m.baseLotsDecimals };
      const { tickUsd } = marketUnits(m);
      expect(rise.ticksToUsdWithMarketParams(1, params)).toBeCloseTo(tickUsd, 12);
      const price = prices[m.symbol]!;
      const riseTicks = Number(rise.priceUsdToTicksWithMarketParams(price, params, "floor"));
      expect(riseTicks).toBe(priceToTicks(price, tickUsd, "floor"));
    }
  }, 30_000);
});
