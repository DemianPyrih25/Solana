/**
 * POST /api/bets {quoteId, wallet} → {betId, tx, describe} (PLAN §7.4). Re-quotes from fresh Phoenix
 * data, enforces geo + attestation + one open bet per asset (D6), composes, simulates and stores
 * a PENDING bet. The tx is unsigned: the user's wallet is fee payer and sole signer.
 */
import { buildBet, betBuildSchema } from "@/server/bets/build";
import { requireDatabase } from "@/server/db-mode";
import { getDeps } from "@/server/deps";
import { requireAllowedRegion, requireRateLimit } from "@/server/guards";
import { handle, json, readJson } from "@/server/http";

export const maxDuration = 30;

export const POST = handle(async (request: Request) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireAllowedRegion(request, deps.env);
  requireRateLimit(request, deps.actionLimiter, "bets");
  const input = betBuildSchema.parse(await readJson(request));
  return json(await buildBet(deps, input));
});
