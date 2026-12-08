import { describe, expect, it } from "vitest";
import { NUDGE_DRIFT, NUDGE_MIN_AGE_MS, needsNudge } from "./use-shared-quote";

// Coin-flip cards pass the chance they show at the live mark; a quote made at a chance that far
// off is asked again early, so If right / If wrong never trail the chance by a whole refresh.
describe("needsNudge", () => {
  it("refreshes a quote whose chance drifted from the live one", () => {
    expect(needsNudge(0.493, 0.493 + NUDGE_DRIFT, NUDGE_MIN_AGE_MS)).toBe(true);
    expect(needsNudge(0.52, 0.49, 60_000)).toBe(true);
  });
  it("keeps a quote that still matches the chance shown", () => {
    expect(needsNudge(0.493, 0.494, 60_000)).toBe(false);
  });
  it("never asks more often than the minimum age (rate limit)", () => {
    expect(needsNudge(0.4, 0.6, NUDGE_MIN_AGE_MS - 1)).toBe(false);
  });
  it("ignores missing chances", () => {
    expect(needsNudge(Number.NaN, 0.5, 60_000)).toBe(false);
    expect(needsNudge(0.5, Number.NaN, 60_000)).toBe(false);
  });
});
