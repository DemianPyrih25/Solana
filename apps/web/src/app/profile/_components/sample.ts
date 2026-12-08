import type { BetView } from "@/lib/api/types";

/**
 * Dev-only illustration for `/profile?sample=1` (never in production): bets shaped like the
 * mockup's account so the full layout can be checked against design.pen without a funded wallet.
 */
export function sampleBets(now: number): BetView[] {
  const day = 86_400_000;
  const rows: [string, "up" | "down", number, number, number, number, string, number | null, number][] = [
    // symbol, dir, upper, lower, stake, chance, status, returned, daysAgo(opened)
    ["SOL", "up", 66, 57, 20, 0.278, "OPEN", null, 0.6],
    ["BTC", "up", 47_500, 44_000, 10, 0.343, "OPEN", null, 1.2],
    ["ETH", "up", 1600, 1350, 50, 0.52, "OPEN", null, 1.3],
    ["SOL", "up", 60, 54, 20, 0.403, "WON", 49.59, 2.5],
    ["ETH", "up", 1700, 1500, 15, 0.3, "LOST_STOP", 0, 4],
    ["SOL", "up", 75, 66, 10, 0.192, "CASHED_OUT", 13.02, 4.2],
    ["SUI", "up", 0.75, 0.65, 20, 0.3, "WON", 66.67, 9],
    ["SOL", "up", 75, 66, 10, 0.636, "WON", 15.7, 7],
    ["BTC", "up", 48_000, 45_000, 20, 0.41, "WON", 45, 12],
    ["SOL", "down", 62, 55, 10, 0.37, "LOST_STOP", 0, 15],
    ["ETH", "up", 1500, 1400, 25, 0.5, "WON", 48, 18],
    ["XRP", "up", 0.77, 0.7, 10, 0.5, "LOST_STOP", 0, 21],
    ["BTC", "up", 47_000, 44_000, 15, 0.45, "WON", 31, 24],
    ["SOL", "up", 58, 52, 20, 0.5, "WON", 38, 27],
  ];
  return rows.map(([symbol, direction, upper, lower, stake, chance, status, returned, ago], i) => {
    const openedAt = new Date(now - ago * day).toISOString();
    const settled = returned !== null;
    return {
      id: `sample-${i}`,
      code: `sample${i}`,
      symbol,
      direction,
      upper,
      lower,
      stake,
      entryPrice: null,
      chanceAtEntry: chance,
      status: status as BetView["status"],
      openedAt,
      settledAt: settled ? new Date(now - ago * day + 19 * 3_600_000).toISOString() : null,
      getBackIfTarget: stake / chance,
      getBackIfStop: 0,
      ...(settled ? { returned, result: returned - stake } : { cashOutValue: stake * 1.17, liveChance: chance + 0.05 }),
      openSig: `sampleOpen${i}xxxxxxxxxxxxxxxxxxxx${i}Lw`,
      closeSig: settled ? `sampleClose${i}xxxxxxxxxxxxxxxxxx${i}cd` : null,
      isCanary: false,
    };
  });
}
