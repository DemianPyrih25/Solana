import { describe, expect, it } from "vitest";
import { simulateWalk } from "./fast-forward";
import { demoQuote } from "./fixtures";
import {
  demoBetView,
  DemoError,
  demoSummary,
  fundingSoFar,
  levelExit,
  newDemoState,
  parseDemoState,
  placeDemoBet,
  returnAt,
  settleDemoBySimulation,
  type DemoSimulation,
  type DemoState,
} from "./model";

const T0 = 1_765_000_000_000;
const DAY = 86_400_000;
let seed = 3;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

function open(direction: "up_first" | "down_first" = "up_first") {
  return placeDemoBet(newDemoState(T0), demoQuote({ direction }), { now: T0, random });
}

function simOf(start: number, s: number, upper = 70, lower = 58, sigmaDay = 0.045): DemoSimulation {
  const w = simulateWalk({ start, upper, lower, sigmaDay, seed: s });
  return { seed: w.seed, start, sigmaDay, sigmaSource: "realized-1h", hit: w.hit, simDays: w.simDays };
}

/** A seed whose path touches `hit` first. */
function seedFor(hit: "upper" | "lower"): number {
  for (let s = 1; s < 1000; s++) if (simulateWalk({ start: 62.03, upper: 70, lower: 58, sigmaDay: 0.045, seed: s }).hit === hit) return s;
  throw new Error("no seed");
}

describe("settleDemoBySimulation", () => {
  it("Won at the target: engine exit (target − TP slippage), §4.5 amount with funding for real + simulated time, balance credited", () => {
    const { state, bet } = open();
    const sim = simOf(62.03, seedFor("upper"));
    const now = T0 + 5 * 60_000;
    const r = settleDemoBySimulation(state, bet.id, sim, now);
    const exit = levelExit(bet, "target");
    const expected = returnAt(bet, exit, now + sim.simDays * DAY);
    expect(r.bet.status).toBe("WON");
    expect(r.bet.settledBy).toBe("simulation");
    expect(r.bet.exitPrice).toBe(exit);
    expect(r.bet.returned).toBe(expected);
    expect(r.bet.settledAt).toBe(now);
    expect(r.state.balance).toBeCloseTo(90 + expected, 2);
    // Within cents of the quote's "get back" (the difference is funding for the time actually open).
    expect(Math.abs(expected - bet.quoted.getBackIfTarget)).toBeLessThan(0.5);
    // Funding for the simulated hours is charged (a long bet pays φ > 0).
    expect(returnAt(bet, exit, now)).toBeGreaterThanOrEqual(expected);
    expect(fundingSoFar(bet, now + sim.simDays * DAY)).toBeGreaterThan(fundingSoFar(bet, now));
  });

  it("Stopped at the floor: engine exit (floor − SL slippage), loss capped at the stake", () => {
    const { state, bet } = open();
    const sim = simOf(62.03, seedFor("lower"));
    const r = settleDemoBySimulation(state, bet.id, sim, T0 + 60_000);
    expect(r.bet.status).toBe("LOST_STOP");
    expect(r.bet.exitPrice).toBe(levelExit(bet, "stop"));
    expect(r.bet.returned).toBe(returnAt(bet, levelExit(bet, "stop"), T0 + 60_000 + sim.simDays * DAY));
    expect(r.bet.returned!).toBeGreaterThanOrEqual(0);
    expect(r.bet.returned!).toBeLessThan(bet.stake);
    expect(Math.abs(r.bet.returned! - bet.quoted.getBackIfStop)).toBeLessThan(0.5);
  });

  it("down bets: the lower level is their target", () => {
    const { state, bet } = open("down_first");
    expect(bet.target).toBe(58);
    const r = settleDemoBySimulation(state, bet.id, simOf(62.03, seedFor("lower")), T0 + 1000);
    expect(r.bet.status).toBe("WON");
    expect(settleDemoBySimulation(state, bet.id, simOf(62.03, seedFor("upper")), T0 + 1000).bet.status).toBe("LOST_STOP");
  });

  it("refuses a bet that already settled (a live touch during the animation wins) and unknown ids", () => {
    const { state, bet } = open();
    const once = settleDemoBySimulation(state, bet.id, simOf(62.03, 1), T0 + 1000).state;
    expect(() => settleDemoBySimulation(once, bet.id, simOf(62.03, 2), T0 + 2000)).toThrow(DemoError);
    try {
      settleDemoBySimulation(once, bet.id, simOf(62.03, 2), T0 + 2000);
    } catch (e) {
      expect((e as DemoError).code).toBe("NOT_OPEN");
    }
    expect(() => settleDemoBySimulation(state, "demo-nope", simOf(62.03, 2), T0)).toThrow("doesn't exist");
  });

  it("keeps the record for Replay: the stored seed re-makes the same path and the same touch", () => {
    const { state, bet } = open();
    const s = seedFor("upper");
    const walk = simulateWalk({ start: 62.4, upper: bet.upper, lower: bet.lower, sigmaDay: 0.05, seed: s });
    const sim: DemoSimulation = { seed: s, start: 62.4, sigmaDay: 0.05, sigmaSource: "quote", hit: walk.hit, simDays: walk.simDays };
    const settled = settleDemoBySimulation(state, bet.id, sim, T0 + 1000).state;
    // Survives storage.
    const stored = parseDemoState(JSON.parse(JSON.stringify(settled))) as DemoState;
    const rec = stored.bets[0]!.simulation!;
    const again = simulateWalk({ start: rec.start, upper: bet.upper, lower: bet.lower, sigmaDay: rec.sigmaDay, seed: rec.seed });
    expect(again.prices).toEqual(walk.prices);
    expect(again.hit).toBe(rec.hit);
    // Replaying changes nothing.
    expect(stored.balance).toBe(settled.balance);
  });

  it("views and totals: settled demo view, status line names the simulation, win rate counts it", () => {
    const { state, bet } = open();
    const st = settleDemoBySimulation(state, bet.id, simOf(62.03, seedFor("upper")), T0 + 1000).state;
    const v = demoBetView(st.bets[0]!, undefined, T0 + 1000);
    expect(v.status).toBe("WON");
    expect(v.statusLine).toContain("simulated");
    expect(v.openUrl).toBeNull();
    const sum = demoSummary(st);
    expect(sum.won).toBe(1);
    expect(sum.winRate).toBe(1);
  });
});
