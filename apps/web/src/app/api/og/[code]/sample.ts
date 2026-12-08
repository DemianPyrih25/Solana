import type { ShareResponse } from "@/lib/api-types";

/**
 * Development only (`next dev`): /api/og/sample-live and /api/og/sample-won render the mockup's
 * numbers so the card layout can be checked against design.pen 16 / 16b without a bet in the db.
 */
export function sampleShare(code: string): ShareResponse | null {
  if (process.env.NODE_ENV !== "development") return null;
  if (code !== "sample-live" && code !== "sample-won" && code !== "sample-lost") return null;
  const won = code === "sample-won";
  const lost = code === "sample-lost";
  const settled = won || lost;
  return {
    code: "sol-70-58",
    symbol: "SOL",
    direction: "up",
    directionCode: "up_first",
    question: "Will SOL hit $70 before $58?",
    upper: 70,
    lower: 58,
    target: 70,
    stop: 58,
    tick: 0.01,
    stake: 10,
    wallet: "7xKX…9fQ2",
    chanceAtEntry: 0.319,
    entryMark: 61.83,
    status: won ? "WON" : lost ? "LOST_STOP" : "OPEN",
    statusLabel: won ? "Won" : lost ? "Stopped" : "Open",
    live: !settled,
    settled,
    mark: 61.83,
    liveChance: 0.319,
    progress: 0.32,
    getBackIfTarget: 31.33,
    getBackIfStop: 3.58,
    summary: null,
    returned: won ? 31.33 : lost ? 3.58 : null,
    result: won ? 21.33 : lost ? -6.42 : null,
    openedAt: "2026-12-06T09:12:00Z",
    settledAt: settled ? "2026-12-06T17:42:08Z" : null,
    openUrl: null,
    closeUrl: null,
    isCanary: false,
    take: { mode: "unavailable", upper: null, lower: null, direction: "up", stake: 10, upPct: null, downPct: null },
    updatedAt: "2026-12-06T17:42:08Z",
  };
}
