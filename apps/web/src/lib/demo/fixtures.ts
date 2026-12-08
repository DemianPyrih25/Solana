/**
 * Test fixtures for the demo engine: a QuoteResponse shaped like POST /api/quote returns it
 * (SOL, $70 before $58 at a $62.03 mark, $10 stake). Numbers are internally consistent with the
 * §4.5 math in @before/core (size 1.52 SOL, fee 8.5 bps per side). Imported by *.test.ts only.
 */
import type { QuoteResponse } from "../api-types";

export const FEE = 0.00085;
export const SIZE = 1.52;
export const MARK = 62.03;

export function demoQuote(over: Partial<QuoteResponse> = {}): QuoteResponse {
  const notional = SIZE * MARK;
  return {
    quoteId: "q_demo",
    expiresAt: null,
    ttlMs: 15_000,
    bettable: true,
    canary: false,
    symbol: "SOL",
    direction: "up_first",
    mark: MARK,
    markSlot: 1,
    computedAt: "2026-12-07T00:00:00.000Z",
    levels: {
      upper: { price: 70, ticks: 7000, distance: 0.1285, role: "target" },
      lower: { price: 58, ticks: 5800, distance: 0.065, role: "stop" },
    },
    stake: { usd: 10, native: "10000000" },
    chance: 0.336,
    timing: { meanDays: 3.8, meanIfUpDays: 4.9, meanIfDownDays: 3.3, medianDays: 2.8, p90Days: 8.3, within1Day: 0.15, over7Days: 0.15 },
    outcomes: { getBackIfTarget: 21.79, getBackIfTargetAtLeast: 21.27, getBackIfStop: 3.58, worstCase: 0, feesAndFunding: 0.3 },
    guards: { status: "ok", issues: [] },
    costs: { firstBetSetupSol: null, setupRefundable: null, withdrawFeeUsd: 0.5 },
    underTheHood: {
      side: "long",
      lots: 152,
      size: SIZE,
      notional,
      leverage: notional / 10,
      worstEntry: MARK * 1.003,
      liquidationAtWorstFill: 55,
      liquidationAfterStress: 55.5,
      liquidationBound: 57.42,
      bankruptcy: 55.6,
      stopExecutionPrice: 55.6,
      targetExecutionPrice: 69.65,
      atRisk: 6.42,
      toWin: 11.79,
      centsPerDollar: 35.2,
      overheadPts: 1.6,
      fees: { open: FEE * notional, closeAtTarget: FEE * SIZE * 70, closeAtStop: FEE * SIZE * 58 },
      estFunding: { ifTarget: 0.05, ifStop: 0.03 },
      fundingStressPerDay: 0.001,
      builderRevenue: 0.01,
      sigmaDay: 0.045,
      fundingPerDay: 0.0002,
      order: {} as QuoteResponse["underTheHood"]["order"],
    },
    ...over,
  };
}
