/**
 * GET /api/me/balance?wallet=… → Before balance = Phoenix cross account (PLAN §5.2 F9), idle
 * collateral left in isolated accounts ("Collect"), withdrawal fee. Reconciles bets on read.
 */
import { walletSchema } from "@/server/attest";
import { getBalance } from "@/server/bets/me";
import { requireDatabase } from "@/server/db-mode";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";

export const GET = handle(async (request: Request) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireRateLimit(request, deps.readLimiter, "me-balance");
  const wallet = walletSchema.parse(new URL(request.url).searchParams.get("wallet") ?? "");
  return json(await getBalance(deps, wallet), { headers: { "cache-control": "private, no-store" } });
});
