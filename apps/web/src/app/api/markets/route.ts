/** GET /api/markets: SOL, ETH, BTC params, σ, funding and live mark (PLAN §7.4, D7). */
import { getDeps } from "@/server/deps";
import { handle, json } from "@/server/http";
import { toMarketsResponse } from "@/server/views";

export const GET = handle(async () => {
  const { markets, now } = getDeps();
  const snaps = await markets.all();
  return json(toMarketsResponse(snaps, now()), { headers: { "cache-control": "public, max-age=2" } });
});
