import { readFileSync } from "node:fs";
import { REFERENCE_MARKETS } from "@before/core";
import type { TraderStatePosition } from "@before/phoenix";
import { describe, expect, it } from "vitest";
import { closeLimitTicks, triggerRefs } from "./cashout";
import { parseSpikeArgs, UsageError } from "./options";
import {
  DRY_RUN_AUTHORITY,
  noFillBody,
  openBody,
  oursAt,
  planSpikeBet,
  positionBracketRequest,
  SPIKE_MAX_STAKE_USD,
  toRisePlaceRequest,
} from "./order";
import { findTest, SPIKE_TESTS } from "./plan";

const SOL = REFERENCE_MARKETS.SOL;
const ctx = { authority: DRY_RUN_AUTHORITY, builderAuthority: DRY_RUN_AUTHORITY };

describe("spike bet ($5, ±0.6%, PLAN §8.5)", () => {
  const up = planSpikeBet({ market: SOL, direction: "up", mark: 62.03 });
  const down = planSpikeBet({ market: SOL, direction: "down", mark: 62.03 });

  it("snaps levels to the tick around mark", () => {
    expect(up.upper).toBe(62.4);
    expect(up.lower).toBe(61.66);
    expect(up.transferAmount).toBe(5_000_000n);
  });

  it("passes the §4.4 liquidation check at the worst fill, both directions", () => {
    expect(up.sizing.ok).toBe(true);
    expect(up.sizing.liqAfterFunding).toBeLessThanOrEqual(up.sizing.liqBound);
    expect(down.sizing.ok).toBe(true);
    expect(down.sizing.liqAfterFunding).toBeGreaterThanOrEqual(down.sizing.liqBound);
    expect(up.levels.numBaseLots).toBeGreaterThanOrEqual(20);
  });

  it("never lets the stop execute beyond bankruptcy", () => {
    expect(up.levels.stopLoss.executionTicks * SOL.tick).toBeGreaterThanOrEqual(up.sizing.bankruptcy);
    expect(down.levels.stopLoss.executionTicks * SOL.tick).toBeLessThanOrEqual(down.sizing.bankruptcy);
  });

  it("refuses big stakes and out-of-range distances", () => {
    expect(() => planSpikeBet({ market: SOL, direction: "up", mark: 62, stakeUsd: SPIKE_MAX_STAKE_USD + 1 })).toThrow(RangeError);
    expect(() => planSpikeBet({ market: SOL, direction: "up", mark: 62, rangePct: 0.2 })).toThrow(RangeError);
  });

  it("our liquidation at the worst fill matches the sizing", () => {
    expect(oursAt(up, up.sizing.worstEntry, SOL.maintenance)).toBeCloseTo(up.sizing.liqAtEntry, 9);
  });
});

describe("REST bodies (built by @before/phoenix)", () => {
  const bet = planSpikeBet({ market: SOL, direction: "up", mark: 62.03 });
  const body = openBody(bet, ctx);

  it("is the §4.6 bracket open", () => {
    expect(body).toMatchObject({
      side: "buy",
      numBaseLots: bet.levels.numBaseLots,
      minBaseLotsToFill: bet.levels.numBaseLots,
      maxPriceInTicks: bet.levels.entryLimitTicks,
      transferAmount: 5_000_000,
      sizePercent: 100,
      pdaIndex: 0,
      feePayer: DRY_RUN_AUTHORITY,
    });
    expect(body.greaterTrigger).toMatchObject({ side: "sell", orderKind: "ioc", triggerPriceInTicks: 6240 });
    expect(body.lessTrigger).toMatchObject({ side: "sell", orderKind: "ioc", triggerPriceInTicks: 6166 });
    expect(body).not.toHaveProperty("targetLeverage");
    expect(body).not.toHaveProperty("tpSl");
  });

  it("T4 no-fill puts the entry limit 1% on the wrong side", () => {
    const nf = noFillBody(bet, body, SOL.tick);
    expect(nf.maxPriceInTicks).toBe(Math.round((62.03 * 0.99) / 0.01));
    expect(nf.maxPriceInTicks * SOL.tick).toBeLessThan(bet.mark);
  });

  it("adapts to Rise request types, with optional bid/ask spelling", () => {
    const plain = toRisePlaceRequest(body, "buysell");
    expect(Object.values(plain)).not.toContain(null);
    expect(plain.side).toBe("buy");
    const bidask = toRisePlaceRequest(body, "bidask");
    expect(bidask.side).toBe("bid");
    expect(bidask.greaterTrigger?.side).toBe("ask");
  });

  it("path B bracket targets the isolated subaccount", () => {
    const b = positionBracketRequest(body, 3, "buysell");
    expect(b).toMatchObject({ traderPdaIndex: 0, traderSubaccountIndex: 3, isIsolated: true, sizePercent: 100 });
    expect(b.greaterTrigger?.triggerPriceInTicks).toBe(6240);
  });
});

describe("cash out helpers", () => {
  it("closes inside ±0.5% of mark, rounded against us", () => {
    expect(closeLimitTicks("long", 62.03, 0.01)).toBe(6171);
    expect(closeLimitTicks("short", 62.03, 0.01)).toBe(6235);
  });

  it("maps triggers to (index, direction) by price vs entry, deduped", () => {
    const trig = (p: string) => ({ triggerPriceTicks: p, executionPriceTicks: p, side: "ask" as const, kind: "ioc" as const, maxSizeLots: "0", fillableSizeLots: "0", filledSizeLots: "0", usePercent: true, percent: 100 });
    const pos = {
      symbol: "SOL", positionSequenceNumber: "1", basePositionLots: "196", entryPriceTicks: "6203", virtualQuotePositionLots: "0",
      unsettledFundingQuoteLots: "0", accumulatedFundingQuoteLots: "0", takeProfitTriggers: [], stopLossTriggers: [],
      conditionalTakeProfitTriggers: [{ conditionalTakeProfitId: "0", trigger: trig("6240"), status: "active" }],
      conditionalStopLossTriggers: [
        { conditionalStopLossId: "0", trigger: trig("6166"), status: "active" },
        { conditionalStopLossId: "0", trigger: trig("6166"), status: "active" },
      ],
    } satisfies TraderStatePosition;
    expect(triggerRefs(pos)).toEqual([
      { index: 0, direction: "greater_than" },
      { index: 0, direction: "less_than" },
    ]);
  });
});

describe("CLI options", () => {
  it("defaults to a dry-run SOL up checklist", () => {
    const o = parseSpikeArgs([]);
    expect(o).toMatchObject({ command: "checklist", live: false, symbol: "SOL", direction: "up", path: "a", deposit: "auto", sideStyle: "buysell" });
    expect(o.cuPrice).toBe(50_000n);
  });
  it("parses test flags", () => {
    const o = parseSpikeArgs(["t8", "--via", "rise", "--subaccount", "2", "--symbol", "eth", "--live"]);
    expect(o).toMatchObject({ command: "t8", via: "rise", subaccount: 2, symbol: "ETH", live: true });
  });
  it("rejects bad input", () => {
    expect(() => parseSpikeArgs(["t1", "--symbol", "DOGE"])).toThrow(UsageError);
    expect(() => parseSpikeArgs(["t8", "--subaccount", "0"])).toThrow(UsageError);
    expect(() => parseSpikeArgs(["t1", "--path", "d"])).toThrow(UsageError);
    expect(() => parseSpikeArgs(["t1", "--stake", "abc"])).toThrow(UsageError);
    expect(() => parseSpikeArgs(["t1", "--unknown"])).toThrow();
  });
});

describe("test plan ↔ README", () => {
  it("covers T1–T9 exactly once", () => {
    expect(SPIKE_TESTS.map((t) => t.id).sort()).toEqual(["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9"]);
    expect(findTest("t3")?.title).toBe("Costs");
  });
  it("every test has a row in the README findings table", () => {
    const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
    for (const t of SPIKE_TESTS) expect(readme).toMatch(new RegExp(`^\\| \\*\\*${t.id}\\*\\* `, "m"));
  });
});
