import { describe, expect, it } from "vitest";
import { buildBoard, sampleBoard } from "@/app/leaderboard/board";
import type { BetRecord } from "@/server/bets/model";
import { demoQuote } from "./demo/fixtures";
import { cashOutDemoBet, demoSummary, newDemoState, placeDemoBet, settleDemoBySimulation } from "./demo/model";
import { winRateOf, winStats, winStatsLine } from "./win-rate";

describe("winStats: only bets settled at a level count", () => {
  it("won / (won + stopped); cash-outs counted apart, never as losses", () => {
    const w = winStats(["WON", "WON", "LOST_STOP", "CASHED_OUT", "CASHED_OUT", "CASHED_OUT"].map((status) => ({ status })));
    expect(w).toEqual({ won: 2, stopped: 1, cashedOut: 3, decided: 3, rate: 2 / 3 });
    expect(winStatsLine(w)).toBe("2 won · 1 stopped · 3 cashed out");
  });

  it("a floor gapped through is a stop; open, failed, reversed and external closes are ignored", () => {
    const w = winStats(["WON", "LOST_LIQUIDATED", "OPEN", "NEAR_TARGET", "FAILED_OPEN", "ERROR_REVERSED", "CLOSED_EXTERNALLY", "CLOSED_BY_EXCHANGE"].map((status) => ({ status })));
    expect(w).toMatchObject({ won: 1, stopped: 1, cashedOut: 0, rate: 0.5 });
    expect(winStatsLine(w)).toBe("1 won · 1 stopped");
  });

  it("null with nothing decided (only cash-outs is not a 0 % win rate)", () => {
    expect(winRateOf(0, 0)).toBeNull();
    expect(winStats([{ status: "CASHED_OUT" }]).rate).toBeNull();
    expect(winRateOf(1, 0)).toBe(1);
  });
});

describe("demo path: DemoSummary.winRate", () => {
  it("excludes cash-outs", () => {
    const T0 = 1_765_000_000_000;
    let s = newDemoState(T0);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = placeDemoBet(s, demoQuote(), { now: T0, random: () => (i + 1) / 10 + 0.01 });
      s = r.state;
      ids.push(r.bet.id);
    }
    s = settleDemoBySimulation(s, ids[0]!, { seed: 1, start: 62.03, sigmaDay: 0.045, sigmaSource: "quote", hit: "upper", simDays: 1 }, T0 + 1000).state;
    s = settleDemoBySimulation(s, ids[1]!, { seed: 1, start: 62.03, sigmaDay: 0.045, sigmaSource: "quote", hit: "lower", simDays: 1 }, T0 + 1000).state;
    s = cashOutDemoBet(s, ids[2]!, 61, T0 + 2000).state;
    const sum = demoSummary(s);
    expect(sum).toMatchObject({ won: 1, lost: 1, cashedOut: 1, settled: 3 });
    expect(sum.winRate).toBe(0.5); // not 1/3
  });
});

describe("real path: leaderboard board", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const rec = (status: string, returned: number | null, i: number): BetRecord =>
    ({
      id: `b${i}`,
      wallet: "Wallet1111111111111111111111111111111111111",
      status,
      isCanary: false,
      isDemo: false,
      openedAt: new Date(now - 3_600_000),
      settledAt: new Date(now - 60_000),
      stakeNative: 10_000_000n,
      returnedNative: returned === null ? null : BigInt(Math.round(returned * 1e6)),
      upperTicks: 7000,
      lowerTicks: 5800,
      tickUsd: 0.01,
      direction: "up_first",
      symbol: "SOL",
    }) as unknown as BetRecord;

  it("winRate = won / (won + stopped); cash-outs are in P&L and `cashedOut`, not in the rate", () => {
    const board = buildBoard([rec("WON", 21.79, 1), rec("LOST_STOP", 3.58, 2), rec("CASHED_OUT", 12, 3), rec("CASHED_OUT", 9, 4)], "24h", now);
    const c = board.callers[0]!;
    expect(c).toMatchObject({ settled: 4, won: 1, stopped: 1, cashedOut: 2 });
    expect(c.winRate).toBe(0.5);
    expect(c.pnl).toBeCloseTo(11.79 - 6.42 + 2 - 1, 6);
  });

  it("only cash-outs: ranked by P&L, win rate unknown (null), not 0 %", () => {
    const c = buildBoard([rec("CASHED_OUT", 12, 1)], "24h", now).callers[0]!;
    expect(c.winRate).toBeNull();
    expect(c.cashedOut).toBe(1);
  });

  it("the labelled example board keeps its numbers (no cash-outs in it)", () => {
    const c = sampleBoard("7d", now).callers[0]!;
    expect(c.winRate).toBeCloseTo(c.won / c.settled, 12);
    expect(c.stopped + c.won).toBe(c.settled);
  });
});
