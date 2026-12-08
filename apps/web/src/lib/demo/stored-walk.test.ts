import { describe, expect, it } from "vitest";
import { settledPath } from "@/components/bets/settled-path";
import { downsamplePoints } from "@/lib/price-path";
import { FF_EXPECTED_STEPS, simulateWalk, storedWalk } from "./fast-forward";
import { demoQuote } from "./fixtures";
import { demoBetView, newDemoState, parseDemoState, placeDemoBet, settleDemoBySimulation, type DemoSimulation } from "./model";

const T0 = 1_796_700_000_000;
let s0 = 11;
const random = () => {
  s0 = (s0 * 16807) % 2147483647;
  return s0 / 2147483647;
};

/** What FastForward records: the walk it showed and the simulation it stores with the bet. */
function fastForward(start: number, upper: number, lower: number, seed: number) {
  const walk = simulateWalk({ start, upper, lower, sigmaDay: 0.045, seed, expectedSteps: FF_EXPECTED_STEPS });
  const sim: DemoSimulation = {
    seed,
    start,
    sigmaDay: 0.045,
    sigmaSource: "realized-1h",
    hit: walk.hit,
    simDays: walk.simDays,
    expectedSteps: FF_EXPECTED_STEPS,
    steps: walk.prices.length - 1,
  };
  return { walk, sim };
}

describe("demo Fast-forward path persistence (user item 2)", () => {
  it("the settled bet re-makes exactly the path that was shown, after a storage round trip", () => {
    const placed = placeDemoBet(newDemoState(T0), demoQuote(), { now: T0, random });
    const { walk, sim } = fastForward(62.4, placed.bet.upper, placed.bet.lower, 424242);
    const settled = settleDemoBySimulation(placed.state, placed.bet.id, sim, T0 + 60_000);
    // localStorage round trip.
    const stored = parseDemoState(JSON.parse(JSON.stringify(settled.state)));
    const bet = stored!.bets.find((b) => b.id === placed.bet.id)!;
    expect(bet.settledBy).toBe("simulation");
    const again = storedWalk(bet, bet.simulation!);
    expect(again).not.toBeNull();
    expect(again!.prices).toEqual(walk.prices);
    expect(again!.dtDays).toBe(walk.dtDays);
  });

  it("refuses a re-made walk that isn't the recorded one", () => {
    const { sim } = fastForward(62.4, 70, 58, 99);
    expect(storedWalk({ upper: 70, lower: 58 }, { ...sim, steps: sim.steps! + 1 })).toBeNull();
    expect(storedWalk({ upper: 70, lower: 58 }, { ...sim, hit: sim.hit === "upper" ? "lower" : "upper" })).toBeNull();
    expect(storedWalk({ upper: 58, lower: 70 }, sim)).toBeNull();
  });

  it("the My bets thumbnail draws that same walk, downsampled", () => {
    const placed = placeDemoBet(newDemoState(T0), demoQuote(), { now: T0, random });
    const { walk, sim } = fastForward(62.4, placed.bet.upper, placed.bet.lower, 7);
    const settled = settleDemoBySimulation(placed.state, placed.bet.id, sim, T0 + 60_000);
    const view = demoBetView(settled.bet, undefined, T0 + 60_000);
    const path = settledPath(view, { simulation: sim })!;
    expect(path.source).toBe("simulation");
    const expected = downsamplePoints(
      walk.prices.map((price, time) => ({ time, price })),
      64,
    ).map((p) => p.price);
    expect(path.values).toEqual(expected);
  });
});
