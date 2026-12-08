/** GET /api/markets/:symbol/candles?timeframe=1h&limit=300: mark-price candles, cached 5 s (PLAN §7.4). */
import { z } from "zod";
import type { CandlesResponse } from "@/lib/api-types";
import { CANDLE_TIMEFRAMES } from "@/server/config";
import { getDeps } from "@/server/deps";
import { handle, json } from "@/server/http";
import { assertMvpSymbol } from "@/server/markets";
import { toCandle } from "@/server/views";

const query = z.object({
  timeframe: z.enum(CANDLE_TIMEFRAMES).default("1h"),
  limit: z.coerce.number().int().min(1).max(1000).default(300),
});

export const GET = handle(async (request: Request, ctx: { params: Promise<{ symbol: string }> }) => {
  const symbol = assertMvpSymbol((await ctx.params).symbol);
  const sp = new URL(request.url).searchParams;
  const { timeframe, limit } = query.parse({
    timeframe: sp.get("timeframe") ?? undefined,
    limit: sp.get("limit") ?? undefined,
  });
  const raw = await getDeps().markets.candles(symbol, timeframe, limit);
  const body: CandlesResponse = {
    symbol,
    timeframe,
    candles: [...raw].sort((a, b) => a.time - b.time).map(toCandle),
  };
  return json(body, { headers: { "cache-control": "public, max-age=5" } });
});
