import { describe, expect, it } from "vitest";
import { levelDistance, NEAR_LABEL, NEAR_LEVEL_PCT, nearBadgeOf, nearLevel, nearLevelOf } from "./near-level";
import { watchdogStatus } from "@/server/bets/settlement";

describe("near-level rule (|price − level| / level ≤ 2 %)", () => {
  it("measures the distance relative to the level", () => {
    expect(levelDistance(68.5, 70)).toBeCloseTo(1.5 / 70, 12);
    expect(levelDistance(null, 70)).toBe(Number.POSITIVE_INFINITY);
    expect(levelDistance(0, 70)).toBe(Number.POSITIVE_INFINITY);
    expect(NEAR_LEVEL_PCT).toBe(0.02);
  });

  it("is near at exactly 2 % and not just past it", () => {
    expect(nearLevel(70 * 0.98, 70, 58)).toBe("target"); // 2.000 % below the target
    expect(nearLevel(70 * 0.9799, 70, 58)).toBeNull(); // 2.01 %
    expect(nearLevel(58 * 1.02, 70, 58)).toBe("floor");
    expect(nearLevel(58 * 1.0201, 70, 58)).toBeNull();
    expect(nearLevel(64, 70, 58)).toBeNull();
  });

  it("picks the closer level when both are within 2 %", () => {
    expect(nearLevel(100.5, 101, 100)).toBe("target");
    expect(nearLevel(100.2, 101, 100)).toBe("floor");
    expect(nearLevel(10, 10.1, 9.9)).toBe("target"); // 0.1/10.1 < 0.1/9.9
  });

  it("works for down bets (target below, floor above) and past a level", () => {
    const down = { direction: "down" as const, upper: 70, lower: 58 };
    expect(nearLevelOf(down, 58.5)).toBe("target");
    expect(nearLevelOf(down, 69)).toBe("floor");
    expect(nearLevelOf(down, 57.9)).toBe("target");
    expect(NEAR_LABEL).toEqual({ target: "Near target", floor: "Near floor" });
  });
});

describe("nearBadgeOf (every badge: My bets rows/cards, bet detail)", () => {
  const up = { direction: "up" as const, upper: 70, lower: 58 };
  it("follows the live price, not a stale server status", () => {
    expect(nearBadgeOf({ ...up, status: "OPEN", mark: 69 })).toBe("target");
    expect(nearBadgeOf({ ...up, status: "NEAR_TARGET", mark: 64 })).toBeNull(); // moved away: no badge
    expect(nearBadgeOf({ ...up, status: "OPEN", mark: 64 })).toBeNull(); // 5 % away: the old 5 % rule showed one
    expect(nearBadgeOf({ ...up, status: "NEAR_STOP", mark: 58.9 })).toBe("floor");
  });
  it("uses the server's NEAR_* status (same rule) only without a live price; never on settled bets", () => {
    expect(nearBadgeOf({ ...up, status: "NEAR_TARGET" })).toBe("target");
    expect(nearBadgeOf({ ...up, status: "NEAR_STOP", mark: null })).toBe("floor");
    expect(nearBadgeOf({ ...up, status: "OPEN" })).toBeNull();
    expect(nearBadgeOf({ ...up, status: "WON", mark: 70 })).toBeNull();
    expect(nearBadgeOf({ ...up, status: "LIQ_RISK", mark: 58.5 })).toBeNull();
  });
});

describe("server watchdog uses the same rule", () => {
  const base = {
    bet: { direction: "up_first" as const, openedAt: new Date(0) },
    upper: 70,
    lower: 58,
  };
  it("NEAR_TARGET / NEAR_STOP exactly when nearLevel says so", () => {
    for (const mark of [68.5, 68.7, 69.9, 59, 59.2, 64, 60]) {
      const status = watchdogStatus(watchdogInput(base, mark));
      const near = nearLevel(mark, 70, 58);
      expect(status).toBe(near === "target" ? "NEAR_TARGET" : near === "floor" ? "NEAR_STOP" : "OPEN");
    }
  });
});

// The watchdog input in units.test.ts style (ticks of $0.01).
function watchdogInput(b: { bet: { direction: "up_first"; openedAt: Date }; upper: number; lower: number }, mark: number) {
  return {
    bet: { direction: b.bet.direction, upperTicks: b.upper * 100, lowerTicks: b.lower * 100, tickUsd: 0.01, openedAt: b.bet.openedAt },
    mark,
    marketActive: true,
    liquidationPrice: null,
    beyondSince: null,
    now: 1000,
    p90Days: null,
    unprotected: false,
  } as unknown as Parameters<typeof watchdogStatus>[0];
}
