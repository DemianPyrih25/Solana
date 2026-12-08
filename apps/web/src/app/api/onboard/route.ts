/**
 * POST /api/onboard {wallet[, signedTx]} (PLAN §5.2 F2): registered → ready; Flight onboarding when
 * FLIGHT_ONBOARDING is set up; otherwise returns the API-onboarding tx for the wallet to sign, and
 * relays it to Phoenix (which co-signs and sends) when posted back as {signedTx}.
 */
import { requireDatabase } from "@/server/db-mode";
import { getDeps } from "@/server/deps";
import { requireAllowedRegion, requireRateLimit } from "@/server/guards";
import { handle, json, readJson } from "@/server/http";
import { onboard, onboardSchema } from "@/server/onboard";

export const maxDuration = 30;

export const POST = handle(async (request: Request) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireAllowedRegion(request, deps.env);
  requireRateLimit(request, deps.actionLimiter, "onboard");
  const input = onboardSchema.parse(await readJson(request));
  return json(await onboard(deps, input));
});
