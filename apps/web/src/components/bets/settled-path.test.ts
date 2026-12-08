import { describe, expect, it } from "vitest";
import type { BetView } from "@/lib/api/types";
import { STATUS_COPY } from "@/lib/bet-status";
import { simulateWalk } from "@/lib/demo/fast-forward";
import { demoQuote } from "@/lib/demo/fixtures";
import { cashOutDemoBet, demoBetView, newDemoState, placeDemoBet, settleDemoBySimulation, type DemoSimulation } from "@/lib/demo/model";
import { floorOf, resultOf, returnedOf, targetOf } from "./bet-math";
import { downsample, schematicPath, seedOf, settledEnd, settledPath } from "./settled-path";

const T0 = 1_765_000_000_000;
const MIN = 60_000;
let s0 = 7;
const random = () => {
  s0 = (s0 * 16807) % 2147483647;
  return s0 / 2147483647;
};

function open(direction: "up_first" | "down_first" = "up_first") {
  return placeDemoBet(newDemoState(T0), demoQuote({ direction }), { now: T0, random });
}

/** A Fast-forward record whose seeded walk touches `hit` first. */
function simFor(start: number, upper: number, lower: number, hit: "upper" | "lower"): DemoSimulation {
  for (let seed = 1; seed < 2000; seed++) {
    const w = simulateWalk({ start, upper, lower, sigmaDay: 0.045, seed });
    if (w.hit === hit) return { seed, start, sigmaDay: 0.045, sigmaSource: "realized-1h", hit, simDays: w.simDays };
  }
  throw new Error("no seed");
}

function base(over: Partial<BetView> = {}): BetView {
  return {
    id: "bet-1",
    code: "abc",
    symbol: "SOL",
    direction: "up",
    upper: 68,
    lower: 56,
    stake: 10,
    entryPrice: 62,
    chanceAtEntry: 0.5,
    status: "WON",
    openedAt: new Date(T0).toISOString(),
    settledAt: new Date(T0 + 6 * 3_600_000).toISOString(),
    getBackIfTarget: 15.59,
    getBackIfStop: 3.87,
    openSig: null,
    closeSig: null,
    isCanary: false,
    ...over,
  };
}

describe("settled amounts: what actually came back", () => {
  it("a stopped demo bet shows the floor payout it returned, never the target payout", () => {
    const { state, bet } = open();
    const sim = simFor(bet.entryPrice, bet.upper, bet.lower, bet.target === bet.upper ? "lower" : "upper");
    const r = settleDemoBySimulation(state, bet.id, sim, T0 + 5 * MIN);
    expect(r.bet.status).toBe("LOST_STOP");
    const view = demoBetView(r.bet, undefined, T0 + 6 * MIN);
    const back = returnedOf(view);
    expect(back).toBe(r.bet.returned);
    expect(back).not.toBe(view.getBackIfTarget);
    expect(Math.abs((back ?? 0) - view.getBackIfStop)).toBeLessThan(0.5);
    expect(resultOf(view)).toBeCloseTo((back ?? 0) - view.stake, 2);
    expect(resultOf(view)).toBeLessThan(0);
  });

  it("a won demo bet shows the target payout it returned", () => {
    const { state, bet } = open();
    const sim = simFor(bet.entryPrice, bet.upper, bet.lower, bet.target === bet.upper ? "upper" : "lower");
    const r = settleDemoBySimulation(state, bet.id, sim, T0 + 5 * MIN);
    const view = demoBetView(r.bet, undefined, T0 + 6 * MIN);
    expect(view.status).toBe("WON");
    expect(returnedOf(view)).toBe(r.bet.returned);
    expect(Math.abs((returnedOf(view) ?? 0) - view.getBackIfTarget)).toBeLessThan(0.5);
    expect(resultOf(view)).toBeGreaterThan(0);
  });

  it("a cashed-out demo bet shows the cash-out amount", () => {
    const { state, bet } = open();
    const mark = (bet.upper + bet.lower) / 2;
    const r = cashOutDemoBet(state, bet.id, mark, T0 + 2 * MIN);
    const closed = r.state.bets.find((b) => b.id === bet.id)!;
    const view = demoBetView(closed, undefined, T0 + 3 * MIN);
    expect(returnedOf(view)).toBe(r.value);
    expect(resultOf(view)).toBeCloseTo(r.value - view.stake, 2);
  });

  it("real bets: the returned amount; a floor gapped through with nothing back is $0 and −stake", () => {
    expect(returnedOf(base({ status: "LOST_STOP", returned: 3.32 }))).toBe(3.32);
    expect(resultOf(base({ status: "LOST_STOP", returned: 3.32 }))).toBeCloseTo(-6.68, 10);
    expect(returnedOf(base({ status: "LOST_LIQUIDATED" }))).toBe(0);
    expect(resultOf(base({ status: "LOST_LIQUIDATED" }))).toBe(-10);
    expect(resultOf(base({ status: "LOST_STOP", returned: 3.32, result: -6.7 }))).toBe(-6.7);
    expect(returnedOf(base({ status: "OPEN" }))).toBeNull();
  });
});

describe("settledPath: the thumbnail ends on the level the price touched", () => {
  it("stopped → floor, won → target, for both directions (schematic)", () => {
    for (const direction of ["up", "down"] as const) {
      const stopped = settledPath(base({ direction, status: "LOST_STOP", returned: 3.87 }))!;
      const won = settledPath(base({ direction, status: "WON", returned: 15.59 }))!;
      const b = base({ direction });
      expect(stopped.source).toBe("schematic");
      expect(stopped.at).toBe("floor");
      expect(stopped.values.at(-1)).toBe(floorOf(b));
      expect(won.at).toBe("target");
      expect(won.values.at(-1)).toBe(targetOf(b));
      expect(stopped.values[0]).toBe(62);
      // Strictly between the levels until the touch.
      for (const v of stopped.values.slice(0, -1)) expect(v > 56 && v < 68).toBe(true);
    }
  });

  it("a gapped-through floor ends on the floor too", () => {
    expect(settledPath(base({ status: "LOST_LIQUIDATED" }))!.values.at(-1)).toBe(56);
  });

  it("cashed out → the cash-out price (the demo exit price when known, else read back from the amount)", () => {
    const b = base({ status: "CASHED_OUT", returned: 3.87 + 0.25 * (15.59 - 3.87) });
    expect(settledEnd(b)!.price).toBeCloseTo(56 + 0.25 * 12, 6);
    expect(settledPath(b, { exitPrice: 60.5 })!.values.at(-1)).toBe(60.5);
    expect(settledPath(b)!.at).toBe("cash");
  });

  it("not placed / reversed → no path", () => {
    expect(settledPath(base({ status: "FAILED_OPEN" }))).toBeNull();
    expect(settledPath(base({ status: "ERROR_REVERSED" }))).toBeNull();
  });

  it("different bets draw different paths; the same bet always the same one", () => {
    const a = settledPath(base({ id: "a", status: "LOST_STOP" }))!.values;
    const b = settledPath(base({ id: "b", status: "LOST_STOP" }))!.values;
    expect(a).not.toEqual(b);
    expect(settledPath(base({ id: "a", status: "LOST_STOP" }))!.values).toEqual(a);
    expect(seedOf("a")).not.toBe(seedOf("b"));
  });

  it("a Fast-forward demo bet draws its stored seeded walk", () => {
    const sim = simFor(62, 68, 56, "lower");
    const p = settledPath(base({ status: "LOST_STOP" }), { simulation: sim })!;
    const walk = simulateWalk({ start: 62, upper: 68, lower: 56, sigmaDay: sim.sigmaDay, seed: sim.seed });
    expect(p.source).toBe("simulation");
    expect(p.values[0]).toBe(walk.prices[0]);
    expect(p.values.at(-1)).toBe(56);
    expect(p.values.length).toBeLessThanOrEqual(64);
  });

  it("a walk that touched the other level (a live touch settled it first) is not used", () => {
    const sim = simFor(62, 68, 56, "upper");
    const p = settledPath(base({ status: "LOST_STOP" }), { simulation: sim })!;
    expect(p.source).toBe("schematic");
    expect(p.values.at(-1)).toBe(56);
  });

  it("recorded marks between entry and settlement, clamped to the levels, ending on the touched level", () => {
    const t0 = T0 / 1000;
    const marks = [
      { time: t0 - 3600, close: 70 }, // before entry: ignored
      { time: t0 + 3600, close: 61 },
      { time: t0 + 7200, close: 58.5 },
      { time: t0 + 10800, close: 55.9 }, // a hair past the floor: clamped
      { time: t0 + 30000, close: 50 }, // after settlement: ignored
    ];
    const p = settledPath(base({ status: "LOST_STOP" }), { marks })!;
    expect(p.source).toBe("marks");
    expect(p.values).toEqual([62, 61, 58.5, 56, 56]);
  });

  it("too few marks inside the window → schematic", () => {
    const p = settledPath(base({ status: "WON" }), { marks: [{ time: T0 / 1000 + 60, close: 63 }] })!;
    expect(p.source).toBe("schematic");
  });
});

describe("path helpers", () => {
  it("schematicPath starts at the start and ends exactly at the end", () => {
    const p = schematicPath(60, 68, 68, 56, 42);
    expect(p[0]).toBe(60);
    expect(p.at(-1)).toBe(68);
  });
  it("downsample keeps the first and the last", () => {
    const v = Array.from({ length: 500 }, (_, i) => i);
    const d = downsample(v, 64);
    expect(d).toHaveLength(64);
    expect(d[0]).toBe(0);
    expect(d.at(-1)).toBe(499);
  });
});

describe("wording: a bet settled at the floor is Stopped", () => {
  it("both floor statuses read Stopped", () => {
    expect(STATUS_COPY.LOST_STOP.label).toBe("Stopped");
    expect(STATUS_COPY.LOST_LIQUIDATED.label).toBe("Stopped");
    for (const { label } of Object.values(STATUS_COPY)) expect(label).not.toMatch(/\blost\b/i);
  });
});
