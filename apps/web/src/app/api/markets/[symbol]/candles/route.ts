/**
 * GET /api/markets/:symbol/candles?timeframe=1h&limit=300: the latest mark-price candles, cached 5 s
 * (PLAN §7.4). `&before=<unix s>` pages back: the `limit` candles opening strictly before that time
 * (an empty list once the history runs out); those never change, so the browser keeps them 5 min.
 * `limit` is bucketed and `before` snapped to the timeframe (server/markets.ts `candleRequest`), so
 * odd values share the server cache; per-IP rate limited.
 */
import { z } from "zod";
import type { CandlesResponse } from "@/lib/api-types";
import { CANDLE_TIMEFRAMES } from "@/server/config";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";
import { assertMvpSymbol } from "@/server/markets";
import { toCandle } from "@/server/views";

const query = z.object({
  timeframe: z.enum(CANDLE_TIMEFRAMES).default("1h"),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
  before: z.coerce.number().int().min(1).max(4_102_444_800).optional(),
});

export const GET = handle(async (request: Request, ctx: { params: Promise<{ symbol: string }> }) => {
  const deps = getDeps();
  requireRateLimit(request, deps.readLimiter, "candles");
  const symbol = assertMvpSymbol((await ctx.params).symbol);
  const sp = new URL(request.url).searchParams;
  const { timeframe, limit, before } = query.parse({
    timeframe: sp.get("timeframe") ?? undefined,
    limit: sp.get("limit") ?? undefined,
    before: sp.get("before") ?? undefined,
  });
  const raw = await deps.markets.candles(symbol, timeframe, limit, before);
  const body: CandlesResponse = {
    symbol,
    timeframe,
    candles: [...raw]
      .sort((a, b) => a.time - b.time)
      .map(toCandle)
      .filter((c) => before === undefined || c.time < before),
  };
  // A page before a moment that has passed is final; anything reaching "now" is live.
  const final = before !== undefined && before * 1000 <= deps.now();
  return json(body, { headers: { "cache-control": final ? "public, max-age=300, s-maxage=3600" : "public, max-age=5, s-maxage=5" } });
});
