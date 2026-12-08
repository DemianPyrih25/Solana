/** GET /api/stats: submission metrics (PLAN §12): real bets, distinct wallets, settled, liquidations, volume. */
import type { StatsResponse } from "@/lib/api-types";
import { toStats } from "@/server/bets/views";
import { getDeps } from "@/server/deps";
import { handle, json } from "@/server/http";
import { dailySeries } from "@/server/stats-series";

export const GET = handle(async () => {
  const deps = getDeps();
  const bets = await deps.store.listBets({ onChainOnly: true, includeCanary: true });
  const now = deps.now();
  const body: StatsResponse = { ...toStats(bets, now), medianSecondsVisitToConfirmed: null, daily: dailySeries(bets, now) };
  return json(body, { headers: { "cache-control": "public, max-age=15" } });
});
