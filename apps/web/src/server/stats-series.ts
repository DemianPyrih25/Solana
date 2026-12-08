/**
 * Daily series for /stats (PLAN §12): bets confirmed and settled per UTC day. Pure; the route feeds
 * it the bets confirmed on chain.
 */
import type { StatsDay } from "@/lib/api-types";
import { SETTLED_RESULT, type BetRecord } from "./bets/model";

const DAY_MS = 86_400_000;
const dayKey = (t: number) => new Date(t).toISOString().slice(0, 10);

export function dailySeries(bets: readonly Pick<BetRecord, "openedAt" | "settledAt" | "status" | "isCanary">[], now: number, days = 14): StatsDay[] {
  const start = Math.floor(now / DAY_MS) * DAY_MS - (days - 1) * DAY_MS;
  const out = new Map<string, StatsDay>();
  for (let i = 0; i < days; i++) {
    const day = dayKey(start + i * DAY_MS);
    out.set(day, { day, bets: 0, canary: 0, settled: 0 });
  }
  for (const b of bets) {
    if (b.openedAt) {
      const row = out.get(dayKey(b.openedAt.getTime()));
      if (row) {
        row.bets += 1;
        if (b.isCanary) row.canary += 1;
      }
    }
    if (b.settledAt && SETTLED_RESULT.has(b.status)) {
      const row = out.get(dayKey(b.settledAt.getTime()));
      if (row) row.settled += 1;
    }
  }
  return [...out.values()];
}
