/**
 * "Start with one of these — closest to a coin flip": the suggested levels are worked out from the
 * live price so the engine's chance b ÷ (a + b) stays near 50 % (checked with packages/core and
 * through the real POST /api/quote route on the recorded Phoenix fixtures).
 */
import { probability } from "@before/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as marketsGET } from "@/app/api/markets/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import type * as S from "@/lib/api-types";
import { createFixtureReader, FIXTURE_NOW_MS } from "@/server/__fixtures__/reader";
import { resetDeps, setDepsForTesting } from "@/server/deps";
import { readServerEnv } from "@/server/env";
import { coinFlipLevels, straddles } from "./market-utils";

const onGrid = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;

describe("coinFlipLevels", () => {
  it("SOL at $59.59 asks $62.50 before $56.50 (not the headline $70 / $58)", () => {
    expect(coinFlipLevels(59.59, 0.01)).toEqual({ upper: 62.5, lower: 56.5 });
  });

  it("keeps the engine's chance within 50 % ± 2 % for any live price, on the market tick", () => {
    const cases: [number, number][] = [];
    for (let m = 20; m < 400; m += 0.37) cases.push([Math.round(m * 100) / 100, 0.01]); // SOL-like
    for (let m = 900; m < 6000; m += 13.7) cases.push([Math.round(m * 10) / 10, 0.1]); // ETH-like
    for (let m = 40_000; m < 160_000; m += 977) cases.push([Math.round(m), 1]); // BTC-like
    for (const [mark, tick] of cases) {
      const l = coinFlipLevels(mark, tick);
      const p = probability(mark, l.upper, l.lower, "up");
      expect(Math.abs(p - 0.5), `${mark}: ${l.upper}/${l.lower} → ${p}`).toBeLessThanOrEqual(0.02);
      expect(straddles(l, mark)).toBe(true);
      expect(onGrid(l.upper, tick) && onGrid(l.lower, tick)).toBe(true);
      // About ±5 % (the ticket's "Coin flip" preset), never a hair's-breadth bet.
      expect((l.upper - mark) / mark).toBeGreaterThan(0.035);
      expect((mark - l.lower) / mark).toBeGreaterThan(0.035);
    }
  });

  it("prefers round levels: whole dollars when they already make a coin flip", () => {
    expect(coinFlipLevels(60, 0.01)).toEqual({ upper: 63, lower: 57 });
    expect(coinFlipLevels(100_000, 1)).toEqual({ upper: 105_000, lower: 95_000 });
  });
});

describe("coin-flip suggestions through the engine (POST /api/quote)", () => {
  beforeEach(() => setDepsForTesting({ phoenix: createFixtureReader(), now: () => FIXTURE_NOW_MS, env: readServerEnv({ NODE_ENV: "test" }) }));
  afterEach(() => resetDeps());

  it("every listed market gets a bettable ~50 % quote", async () => {
    const markets = (await (await marketsGET()).json()) as S.MarketsResponse;
    expect(markets.markets.length).toBeGreaterThan(0);
    for (const m of markets.markets) {
      const l = coinFlipLevels(m.mark, m.tickUsd);
      const res = await quotePOST(
        new Request("http://localhost/api/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ symbol: m.symbol, direction: "up_first", upper: l.upper, lower: l.lower, stake: 10 }),
        }),
      );
      const q = (await res.json()) as S.QuoteResponse;
      expect(res.status, m.symbol).toBe(200);
      expect(Math.abs(q.chance - 0.5), `${m.symbol} ${l.upper}/${l.lower}`).toBeLessThanOrEqual(0.02);
      expect(q.guards.status).not.toBe("blocked");
    }
  }, 30_000);
});
