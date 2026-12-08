/**
 * GET /api/me/bets?wallet=… → my bets, reconciled on read (PLAN §7.4, §7.6, §5.2 F7): live chance,
 * tug-of-war progress, cash-out and hold values for open bets; result and "where is my money" for
 * settled ones. Phoenix/RPC hiccups never fail the read: `stale: true` instead.
 */
import { requireDatabase } from "@/server/db-mode";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";
import { listMyBets } from "@/server/bets/me";
import { walletSchema } from "@/server/attest";

export const maxDuration = 30;

export const GET = handle(async (request: Request) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireRateLimit(request, deps.readLimiter, "me-bets");
  const wallet = walletSchema.parse(new URL(request.url).searchParams.get("wallet") ?? "");
  return json(await listMyBets(deps, wallet), { headers: { "cache-control": "private, no-store" } });
});
