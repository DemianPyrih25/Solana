/** GET /api/geo: visitor country and whether real bets are allowed (D12). Restricted → simulation mode. */
import type { GeoResponse } from "@/lib/api-types";
import { getDeps } from "@/server/deps";
import { evaluateGeo } from "@/server/geo";
import { handle, json } from "@/server/http";

export const GET = handle(async (request: Request) => {
  const body: GeoResponse = evaluateGeo(request.headers, getDeps().env);
  return json(body, { headers: { "cache-control": "private, no-store", vary: "x-vercel-ip-country, cf-ipcountry" } });
});
