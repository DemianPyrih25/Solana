import { describe, expect, it } from "vitest";
import { chance, presetLevels } from "@/lib/levels";
import { matchTicketPreset, TICKET_PRESETS } from "./BetTicket";

describe("ticket presets (user fix #12)", () => {
  const coin = TICKET_PRESETS.find((p) => p.id === "coin-flip");

  it("Coin flip is ±5 % either side, and says so", () => {
    expect(coin).toMatchObject({ label: "Coin flip ±5%", toTarget: 0.05, toStop: 0.05 });
  });

  it("gives levels 5 % above and below the price, a 50 % chance, both directions", () => {
    if (!coin) throw new Error("coin-flip preset missing");
    for (const direction of ["up", "down"] as const) {
      const l = presetLevels(100, coin, direction, 0.01);
      expect(l).toEqual({ upper: 105, lower: 95 });
      expect(chance(100, l, direction)).toBeCloseTo(0.5, 6);
      expect(matchTicketPreset(100, l, direction, 0.01)?.id).toBe("coin-flip");
    }
  });
});
