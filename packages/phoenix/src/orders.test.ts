import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEST_BUILDER, TEST_PUBKEY } from "../test/helpers";
import {
  buildBracketOpenRequest,
  buildCancelConditionalOrderRequest,
  buildReduceOnlyCloseRequest,
  OrderRequestError,
  type BracketOpenParams,
} from "./orders";

// PLAN §4.8 example A (SOL, tick $0.01): U $70, L $58, P0 $62.03, ε 0.3% → P_in 62.216,
// 152 lots, TP exec floor(70·0.995) = 69.65, SL exec clamp = 56.31, stake $10.
const exampleA: BracketOpenParams = {
  authority: TEST_PUBKEY,
  symbol: "SOL",
  direction: "up_first",
  numBaseLots: 152,
  maxPriceInTicks: 6222, // ceil(62.21609 / 0.01)
  transferAmount: 10_000_000,
  upper: { triggerPriceInTicks: 7000, executionPriceInTicks: 6965 },
  lower: { triggerPriceInTicks: 5800, executionPriceInTicks: 5631 },
  flightBuilderAuthority: TEST_BUILDER,
};

// PLAN §4.8 example B (short): P_in = 62.03·0.997, 91 lots, SL exec 72.13, TP exec ceil(58·1.005) = 58.29.
const exampleB: BracketOpenParams = {
  ...exampleA,
  direction: "down_first",
  numBaseLots: 91,
  maxPriceInTicks: 6184, // floor(61.84391 / 0.01)
  upper: { triggerPriceInTicks: 7000, executionPriceInTicks: 7213 },
  lower: { triggerPriceInTicks: 5800, executionPriceInTicks: 5829 },
};

describe("buildBracketOpenRequest (PLAN §4.6, D5)", () => {
  it("long: buy, TP sell on greaterTrigger, SL sell on lessTrigger, sizePercent 100", () => {
    expect(buildBracketOpenRequest(exampleA)).toEqual({
      authority: TEST_PUBKEY,
      symbol: "SOL",
      side: "buy",
      numBaseLots: 152,
      minBaseLotsToFill: 152,
      maxPriceInTicks: 6222,
      transferAmount: 10_000_000,
      greaterTrigger: { side: "sell", orderKind: "ioc", triggerPriceInTicks: 7000, executionPriceInTicks: 6965 },
      lessTrigger: { side: "sell", orderKind: "ioc", triggerPriceInTicks: 5800, executionPriceInTicks: 5631 },
      sizePercent: 100,
      flightBuilderAuthority: TEST_BUILDER,
      feePayer: TEST_PUBKEY,
      pdaIndex: 0,
    });
  });

  it("short: sell, SL buy on greaterTrigger, TP buy on lessTrigger", () => {
    const req = buildBracketOpenRequest(exampleB);
    expect(req.side).toBe("sell");
    expect(req.greaterTrigger).toEqual({ side: "buy", orderKind: "ioc", triggerPriceInTicks: 7000, executionPriceInTicks: 7213 });
    expect(req.lessTrigger).toEqual({ side: "buy", orderKind: "ioc", triggerPriceInTicks: 5800, executionPriceInTicks: 5829 });
  });

  it("never sends tpSl, targetLeverage, skipTransferToParent or allowCrossAndIsolatedForAsset", () => {
    for (const p of [exampleA, exampleB]) {
      const json = JSON.parse(JSON.stringify(buildBracketOpenRequest(p))) as Record<string, unknown>;
      for (const k of ["tpSl", "targetLeverage", "skipTransferToParent", "allowCrossAndIsolatedForAsset"]) {
        expect(json).not.toHaveProperty(k);
      }
    }
  });

  it("rejects an entry limit outside the bracket (level crossed, §4.10)", () => {
    expect(() => buildBracketOpenRequest({ ...exampleA, maxPriceInTicks: 7000 })).toThrow(OrderRequestError);
    expect(() => buildBracketOpenRequest({ ...exampleB, maxPriceInTicks: 5800 })).toThrow(/strictly between/);
  });

  it("rejects legs whose execution price is on the wrong side of the trigger", () => {
    // Long SL sell with a limit ABOVE the trigger could never fill on a drop.
    expect(() =>
      buildBracketOpenRequest({ ...exampleA, lower: { triggerPriceInTicks: 5800, executionPriceInTicks: 5900 } }),
    ).toThrow(/≤ trigger/);
    // Short SL buy with a limit BELOW the trigger.
    expect(() =>
      buildBracketOpenRequest({ ...exampleB, upper: { triggerPriceInTicks: 7000, executionPriceInTicks: 6990 } }),
    ).toThrow(/≥ trigger/);
  });

  it("rejects non-integer or unsafe numbers and bad pubkeys", () => {
    expect(() => buildBracketOpenRequest({ ...exampleA, numBaseLots: 1.5 })).toThrow(/numBaseLots/);
    expect(() => buildBracketOpenRequest({ ...exampleA, transferAmount: 0 })).toThrow(/transferAmount/);
    expect(() => buildBracketOpenRequest({ ...exampleA, transferAmount: 2 ** 60 })).toThrow(/transferAmount/);
    expect(() => buildBracketOpenRequest({ ...exampleA, authority: "not-a-key" })).toThrow(/authority/);
    expect(() => buildBracketOpenRequest({ ...exampleA, flightBuilderAuthority: "0OIl" })).toThrow(/flightBuilder/);
  });

  it("honours an explicit fee payer and pda index", () => {
    const req = buildBracketOpenRequest({ ...exampleA, feePayer: TEST_BUILDER, pdaIndex: 1 });
    expect(req).toMatchObject({ feePayer: TEST_BUILDER, pdaIndex: 1 });
  });
});

describe("buildCancelConditionalOrderRequest (PLAN §7.3 cash-out step 2)", () => {
  it("targets the isolated subaccount", () => {
    expect(
      buildCancelConditionalOrderRequest({
        authority: TEST_PUBKEY,
        symbol: "SOL",
        conditionalOrderIndex: 0,
        executionDirection: "less_than",
        traderSubaccountIndex: 2,
      }),
    ).toEqual({
      authority: TEST_PUBKEY,
      traderPdaIndex: 0,
      symbol: "SOL",
      conditionalOrderIndex: 0,
      executionDirection: "less_than",
      isIsolated: true,
      traderSubaccountIndex: 2,
    });
  });

  it("refuses the cross account (subaccount 0) and unknown directions", () => {
    const base = { authority: TEST_PUBKEY, symbol: "SOL", conditionalOrderIndex: 0, executionDirection: "greater_than" as const };
    expect(() => buildCancelConditionalOrderRequest({ ...base, traderSubaccountIndex: 0 })).toThrow(/traderSubaccountIndex/);
    expect(() =>
      buildCancelConditionalOrderRequest({ ...base, traderSubaccountIndex: 1, executionDirection: "up" as never }),
    ).toThrow(/executionDirection/);
  });
});

describe("buildReduceOnlyCloseRequest (PLAN §7.3 cash-out step 3)", () => {
  it("closes a long with an all-or-none reduce-only sell and no transfer", () => {
    expect(
      buildReduceOnlyCloseRequest({
        authority: TEST_PUBKEY,
        symbol: "SOL",
        positionSide: "long",
        numBaseLots: 152,
        maxPriceInTicks: 6170,
        flightBuilderAuthority: TEST_BUILDER,
      }),
    ).toEqual({
      authority: TEST_PUBKEY,
      symbol: "SOL",
      side: "sell",
      numBaseLots: 152,
      minBaseLotsToFill: 152,
      maxPriceInTicks: 6170,
      isReduceOnly: true,
      transferAmount: 0,
      flightBuilderAuthority: TEST_BUILDER,
      feePayer: TEST_PUBKEY,
      pdaIndex: 0,
    });
  });

  it("closes a short with a buy", () => {
    const req = buildReduceOnlyCloseRequest({
      authority: TEST_PUBKEY,
      symbol: "SOL",
      positionSide: "short",
      numBaseLots: 91,
      maxPriceInTicks: 6230,
      flightBuilderAuthority: TEST_BUILDER,
    });
    expect(req.side).toBe("buy");
  });
});

describe("safety: this package builds UNSIGNED transactions only (PLAN §7.8)", () => {
  const SOURCES = [
    "client.ts", "orders.ts", "http.ts", "ix-client.ts", "rpc.ts", "compose.ts", "describe.ts", "chain-state.ts",
    "rise-adapter.ts", "bet-tx.ts", "cashout-tx.ts", "onboarding.ts", "tx-config.ts", "tx-deps.ts",
  ];
  const read = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8");

  it("the HTTP layer issues only GET and POST (POST is for builder routes)", () => {
    const src = read("http.ts");
    expect(src).toContain('method: "GET"');
    expect(src).not.toMatch(/method:\s*["'](PUT|PATCH|DELETE)["']/);
  });

  it("the read client never touches /v1/ix/ routes; only ix-client.ts posts to them", () => {
    for (const f of ["client.ts", "orders.ts", "http.ts"]) {
      expect(read(f)).not.toMatch(/getJson[^;]*\/v1\/ix\//);
      expect(read(f)).not.toMatch(/fetch\([^)]*ix\//);
    }
  });

  it("no source signs, sends, airdrops or handles secret keys", () => {
    for (const f of SOURCES) {
      const src = read(f);
      expect(src, f).not.toMatch(/signTransaction|signAndSend|partiallySign|sendTransaction|sendAndConfirm|requestAirdrop/);
      expect(src, f).not.toMatch(/generateKeyPair|createKeyPairSignerFromBytes|createKeyPairFromBytes|secretKey|privateKey/i);
    }
  });
});
