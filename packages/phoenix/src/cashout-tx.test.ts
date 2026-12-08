import { describe, expect, it } from "vitest";
import { loadFixture } from "../test/helpers";
import { BUILDER, fakeAddress, fakeDeps, fakeRise, LIVE_TRADER } from "../test/tx-helpers";
import { buildCashOutTransaction, closeLimitTicks, walkBook } from "./cashout-tx";
import {
  findBetPosition,
  settlementInput,
  terminalHint,
  tokenAmountNative,
  traderFunding,
  type IsolatedPosition,
} from "./chain-state";
import { inspectWireTransaction } from "./describe";
import type { OrderbookView, PositionsPage, TraderStateSnapshotResponse } from "./types";

const book = loadFixture<OrderbookView>("orderbook-SOL.json");
const active = () => loadFixture<TraderStateSnapshotResponse>("trader-state-active.json");

/** The recorded active trader plus a synthetic isolated SOL bet with a bracket and an idle child. */
function withBet(): TraderStateSnapshotResponse {
  const s = active();
  const subs = s.snapshot.subaccounts;
  const cross = subs[0]!;
  cross.positions = (cross.positions ?? []).filter((p) => p.symbol !== "SOL");
  const trig = (price: string, exec: string) => ({
    triggerPriceTicks: price, executionPriceTicks: exec, side: "ask" as const, kind: "ioc" as const,
    maxSizeLots: "152", fillableSizeLots: "152", filledSizeLots: "0", usePercent: true, percent: 100,
  });
  subs.push({
    subaccountIndex: 7,
    sequence: 0,
    collateral: "9920000",
    positions: [
      {
        symbol: "SOL", positionSequenceNumber: "1", basePositionLots: "152", entryPriceTicks: "6203", entryPriceUsd: "62.03",
        virtualQuotePositionLots: "-942856", unsettledFundingQuoteLots: "-1200", accumulatedFundingQuoteLots: "0",
        takeProfitTriggers: [], stopLossTriggers: [],
        conditionalTakeProfitTriggers: [{ conditionalTakeProfitId: "0", trigger: trig("7000", "6965"), status: "active" }],
        conditionalStopLossTriggers: [{ conditionalStopLossId: "0", trigger: trig("5800", "5631"), status: "active" }],
      },
    ],
  });
  subs.push({ subaccountIndex: 9, sequence: 0, collateral: "3580000" });
  return s;
}

describe("chain-state", () => {
  it("reads the recorded active trader: collateral is NATIVE USDC, withdrawable caps free", () => {
    const f = traderFunding(active());
    expect(f.hasCrossAccount).toBe(true);
    expect(f.state).toBe("cold");
    expect(f.crossCollateralNative).toBe(BigInt(active().snapshot.subaccounts[0]!.collateral));
    expect(f.crossFreeNative).toBeLessThanOrEqual(f.crossCollateralNative);
    expect(f.crossFreeNative).toBe(tokenAmountNative(active().snapshot.subaccounts[0]!.margin!.withdrawableQuoteCollateral));
    expect(f.openSymbols).toContain("SOL"); // why an isolated SOL order was refused live (cross SOL position)
    expect(f.isolatedPositions.length).toBe(1);
  });

  it("finds the isolated bet, its triggers and idle children", () => {
    const f = traderFunding(withBet());
    expect(f.idleChildSubaccounts).toEqual([9]);
    const p = findBetPosition(f, "SOL")!;
    expect(p).toMatchObject({ subaccountIndex: 7, side: "long", lots: 152, entryPriceTicks: 6203, collateralNative: 9_920_000n });
    expect(p.triggers).toEqual([
      { kind: "takeProfit", index: 0, executionDirection: "greater_than", triggerPriceTicks: 7000, executionPriceTicks: 6965, status: "active" },
      { kind: "stopLoss", index: 0, executionDirection: "less_than", triggerPriceTicks: 5800, executionPriceTicks: 5631, status: "active" },
    ]);
    expect(findBetPosition(f, "ETH")).toBeUndefined();
  });

  it("a never-onboarded wallet (System Program) reads as zero balance", () => {
    const f = traderFunding(loadFixture<TraderStateSnapshotResponse>("trader-state-cold.json"));
    expect(f.crossCollateralNative).toBe(0n);
    expect(f.crossFreeNative).toBe(0n);
    expect(f.isolatedPositions).toEqual([]);
  });

  it("tokenAmountNative rescales decimals", () => {
    expect(tokenAmountNative({ value: 1_500_000, decimals: 6, ui: "1.5" })).toBe(1_500_000n);
    expect(tokenAmountNative({ value: 15, decimals: 1, ui: "1.5" })).toBe(1_500_000n);
    expect(tokenAmountNative({ value: 1_500_000_000, decimals: 9, ui: "1.5" })).toBe(1_500_000n);
    expect(tokenAmountNative(undefined)).toBeUndefined();
  });

  it("settlement input from positions (§4.9)", () => {
    const page = loadFixture<PositionsPage>("positions-synthetic.json");
    const won = settlementInput(page.data, { symbol: "SOL", subaccountIndex: 1, stakeUsd: 10 });
    expect(won).toMatchObject({ found: true, status: "closed", closeReason: "takeProfit", hint: "WON", subaccountIndex: 1 });
    expect(won.returnedUsd).toBeCloseTo(21.78, 2);
    const open = settlementInput(page.data, { symbol: "SOL", openedAfterMs: Date.parse("2026-12-07T00:00:00Z") });
    expect(open).toMatchObject({ found: true, status: "open", subaccountIndex: 2 });
    expect(open.hint).toBeUndefined();
    expect(settlementInput(page.data, { symbol: "BTC" })).toEqual({ found: false });
  });

  it("terminalHint follows the §4.9 table", () => {
    expect(terminalHint("stopLoss")).toBe("LOST_STOP");
    expect(terminalHint("liquidated")).toBe("LOST_LIQUIDATED");
    expect(terminalHint("adl")).toBe("CLOSED_BY_EXCHANGE");
    expect(terminalHint("marketSettled")).toBe("CLOSED_BY_EXCHANGE");
    expect(terminalHint("reversed")).toBe("ERROR_REVERSED");
    expect(terminalHint("closed")).toBeUndefined();
    expect(terminalHint("closed", true)).toBe("CASHED_OUT");
    expect(terminalHint("closed", false)).toBe("CLOSED_EXTERNALLY");
  });
});

describe("cash-out", () => {
  it("walks the recorded book and sets the limit 0.5% beyond the worst level", () => {
    const w = walkBook(book, "long", 1.52);
    expect(w).toMatchObject({ filled: true, worst: 60.99 });
    expect(w.vwap).toBeCloseTo(60.99, 9);
    expect(closeLimitTicks("long", w.worst, 0.01)).toBe(6068); // floor(60.99·0.995 / 0.01)
    const s = walkBook(book, "short", 30);
    expect(s.worst).toBe(61.01);
    expect(closeLimitTicks("short", s.worst, 0.01)).toBe(6132); // ceil(61.01·1.005 / 0.01)
    expect(walkBook(book, "long", 1e9).filled).toBe(false);
  });

  const pos = (): IsolatedPosition => findBetPosition(traderFunding(withBet()), "SOL")!;

  it("one atomic tx: cancel both legs + reduce-only close + :close memo", async () => {
    const deps = fakeDeps();
    const built = await buildCashOutTransaction({ betId: "bet_7f3a", authority: LIVE_TRADER, position: pos(), tick: 0.01, lot: 0.01, book }, deps);
    expect(built.limitTicks).toBe(6068);
    expect(built.cancelled).toEqual([
      { index: 0, executionDirection: "greater_than" },
      { index: 0, executionDirection: "less_than" },
    ]);
    expect(deps.ix.calls.map((c) => c.route)).toEqual(["cancel", "cancel", "market"]);
    expect(deps.ix.calls[0]!.body).toMatchObject({ isIsolated: true, traderSubaccountIndex: 7, traderPdaIndex: 0, symbol: "SOL" });
    expect(deps.ix.calls[2]!.body).toMatchObject({
      side: "sell", numBaseLots: 152, minBaseLotsToFill: 152, isReduceOnly: true, transferAmount: 0, maxPriceInTicks: 6068,
      flightBuilderAuthority: BUILDER, flightFeeCollectorTrader: fakeAddress(999),
    });
    const tx = built.transaction;
    expect(tx.memo).toBe("before:v1:bet_7f3a:close");
    expect(inspectWireTransaction(tx.base64).memo).toBe("before:v1:bet_7f3a:close");
    expect(tx.signers).toEqual([LIVE_TRADER]);
    expect(tx.description.summary).toMatch(/cancel 2 exit orders, close isolated long 1.52 SOL in subaccount 7/);
  });

  it("Rise fallback targets the explicit subaccount (T6)", async () => {
    const calls: unknown[] = [];
    const deps = fakeDeps({ rise: fakeRise({ pathBOpen: async (p) => (calls.push(p), { instructions: [], subaccountIndex: p.subaccountIndex ?? 0 }) }) });
    await buildCashOutTransaction({ betId: "b1", authority: LIVE_TRADER, position: pos(), tick: 0.01, lot: 0.01, limitTicks: 6000, closePath: "rise" }, deps);
    expect(calls[0]).toMatchObject({ subaccountIndex: 7, isReduceOnly: true, side: "sell", numBaseLots: 152, priceInTicksLimit: 6000, transferAmountNative: 0n });
    expect(deps.ix.calls.map((c) => c.route)).toEqual(["cancel", "cancel"]);
  });

  it("refuses when there is no isolated position", async () => {
    const p = { ...pos(), lots: 0 };
    await expect(buildCashOutTransaction({ betId: "b", authority: LIVE_TRADER, position: p, tick: 0.01, lot: 0.01, book }, fakeDeps())).rejects.toMatchObject({ code: "NO_LOTS" });
  });
});
