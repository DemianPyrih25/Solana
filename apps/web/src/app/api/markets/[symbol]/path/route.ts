/**
 * GET /api/markets/:symbol/path: the recorded Phoenix mark price over a window, as [unix s, close] pairs.
 *
 *   ?from=<unix s>&to=<unix s>   a bet's life (entry → settlement); final once it ended, cached for hours
 *   ?last=<seconds>              the price so far, up to now (the "You're in" thumbnail), cached 20 s
 *   &max=<2..1500>               downsample (thumbnails ask for 64); default 1500
 *
 * The timeframe is the finest that keeps the window at or under 1,500 candles (1m up to ~25 h).
 * Read-only: one GET /v1/candles per window on a cache miss (see server/price-path.ts; windows are
 * keyed by their candles, so seconds inside the same candle share one entry). Per-IP rate limited.
 */
import { z } from "zod";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { ApiError, handle, json } from "@/server/http";
import { assertMvpSymbol } from "@/server/markets";
import { pricePathService } from "@/server/price-path";
import { MAX_PATH_POINTS, MAX_PATH_SPAN_SEC, MAX_RECENT_SEC, type PricePathResponse } from "@/lib/price-path";

const unix = z.coerce.number().int().min(1_500_000_000).max(4_102_444_800);
const query = z.object({
  from: unix.optional(),
  to: unix.optional(),
  last: z.coerce.number().int().min(60).max(MAX_RECENT_SEC).optional(),
  max: z.coerce.number().int().min(2).max(MAX_PATH_POINTS).default(MAX_PATH_POINTS),
});

export const GET = handle(async (request: Request, ctx: { params: Promise<{ symbol: string }> }) => {
  const deps = getDeps();
  requireRateLimit(request, deps.readLimiter, "path");
  const symbol = assertMvpSymbol((await ctx.params).symbol);
  const sp = new URL(request.url).searchParams;
  const q = query.parse({
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    last: sp.get("last") ?? undefined,
    max: sp.get("max") ?? undefined,
  });
  const nowSec = Math.floor(deps.now() / 1000);
  let from: number;
  let to: number;
  let live: boolean;
  if (q.last !== undefined) {
    // Rounded up to the minute so every visitor in that minute shares one cached window.
    to = Math.ceil(nowSec / 60) * 60;
    from = to - q.last;
    live = true;
  } else {
    if (q.from === undefined || q.to === undefined) throw new ApiError(400, "BAD_REQUEST", "Send from and to (unix seconds), or last (seconds).");
    from = q.from;
    to = Math.min(q.to, nowSec + 60);
    if (!(to > from)) throw new ApiError(400, "BAD_REQUEST", "to must be after from.");
    if (to - from > MAX_PATH_SPAN_SEC) throw new ApiError(400, "BAD_REQUEST", "That window is too long.");
    live = to >= nowSec - 120;
  }
  const r = await pricePathService(deps.phoenix, deps.now).path(symbol, from, to, q.max);
  const body: PricePathResponse = {
    symbol,
    timeframe: r.timeframe,
    frameSec: r.frameSec,
    from: r.from,
    to: r.to,
    points: r.points.map((p) => [p.time, p.price] as const),
  };
  return json(body, { headers: { "cache-control": live ? "public, max-age=15, s-maxage=15" : "public, max-age=3600, s-maxage=21600" } });
});
