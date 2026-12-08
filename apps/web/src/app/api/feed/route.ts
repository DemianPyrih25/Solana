/**
 * GET /api/feed: public real-bet strip, polled every 10 s (PLAN §5.2 F0, §11.2 feed privacy:
 * 10 s delay, bucketed stake, truncated wallet). Only bets confirmed on chain; never fake rows.
 */
import type { FeedResponse } from "@/lib/api-types";
import { toFeedItems } from "@/server/bets/views";
import { FEED_DELAY_SECONDS } from "@/server/config";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";

export const GET = handle(async (request: Request) => {
  requireRateLimit(request, getDeps().readLimiter, "feed");
  const deps = getDeps();
  const now = deps.now();
  const bets = await deps.store.listBets({ onChainOnly: true, includeCanary: true, limit: 200 });
  const body: FeedResponse = { items: toFeedItems(bets, now), delaySeconds: FEED_DELAY_SECONDS, updatedAt: new Date(now).toISOString() };
  return json(body, { headers: { "cache-control": "public, max-age=5, s-maxage=5" } });
});
