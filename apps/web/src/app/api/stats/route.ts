/**
 * GET /api/stats: submission metrics (PLAN §12): real bets, distinct wallets, settled, liquidations,
 * volume. Reads at most PUBLIC_READ_LIMIT bets; per-IP rate limited.
 */
import type { StatsResponse } from "@/lib/api-types";
import { toStats } from "@/server/bets/views";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";
import { PUBLIC_READ_LIMIT } from "@/server/public-bets";
import { dailySeries } from "@/server/stats-series";

export const GET = handle(async (request: Request) => {
  const deps = getDeps();
  requireRateLimit(request, deps.readLimiter, "stats");
  const bets = await deps.store.listBets({ onChainOnly: true, includeCanary: true, limit: PUBLIC_READ_LIMIT });
  const now = deps.now();
  const body: StatsResponse = { ...toStats(bets, now), medianSecondsVisitToConfirmed: null, daily: dailySeries(bets, now) };
  return json(body, { headers: { "cache-control": "public, max-age=15, s-maxage=15" } });
});
