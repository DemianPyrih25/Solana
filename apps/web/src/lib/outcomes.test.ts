import { describe, expect, it } from "vitest";
import { avgBack, outcomeCopy, outcomeLine } from "./outcomes";

describe("outcome copy (one format on every card)", () => {
  it("leads with profit / loss and keeps get back as the second line", () => {
    const c = outcomeCopy(10, { getBackIfTarget: 22.94, getBackIfStop: 3.68 });
    expect(c).toEqual({
      right: "+$12.94",
      wrong: "−$6.32",
      backRight: "$22.94",
      backWrong: "$3.68",
      back: "get back $22.94 if right · $3.68 if wrong",
    });
    expect(outcomeLine(10, { getBackIfTarget: 22.94, getBackIfStop: 3.68 })).toBe("If right +$12.94 · If wrong −$6.32");
  });

  it("never shows a negative profit or loss, and rounds to the cent", () => {
    expect(outcomeCopy(10, { getBackIfTarget: 9.995, getBackIfStop: 0 })).toMatchObject({ right: "+$0.00", wrong: "−$10.00", backWrong: "$0.00" });
    expect(outcomeCopy(25, { getBackIfTarget: 61.333, getBackIfStop: 9.1249 })).toMatchObject({ right: "+$36.33", wrong: "−$15.88" });
  });
});

describe("average get-back (Why the odds are fair)", () => {
  it("equals the stake minus fees and funding on a real engine quote", async () => {
    const { setDepsForTesting, resetDeps } = await import("@/server/deps");
    const { createFixtureReader, FIXTURE_NOW_MS } = await import("@/server/__fixtures__/reader");
    const { readServerEnv } = await import("@/server/env");
    const { POST } = await import("@/app/api/quote/route");
    const { adaptQuote } = await import("@/lib/api/adapt");
    setDepsForTesting({ phoenix: createFixtureReader(), now: () => FIXTURE_NOW_MS, env: readServerEnv({ NODE_ENV: "test" }) });
    try {
      const res = await POST(
        new Request("http://localhost/api/quote", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ symbol: "SOL", direction: "up_first", upper: 70, lower: 58, stake: 10 }),
        }),
      );
      const q = adaptQuote(await res.json());
      expect(avgBack(q)).toBeCloseTo(10 - q.outcomes.cost, 3);
      expect(q.outcomes.getBackIfTarget).toBeLessThan(10 / q.chance);
    } finally {
      resetDeps();
    }
  }, 30_000);
});
