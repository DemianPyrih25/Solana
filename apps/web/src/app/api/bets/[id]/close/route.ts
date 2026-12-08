/**
 * POST /api/bets/:id/close {wallet} → unsigned cash-out / collect tx (PLAN §7.3, §4.7, §5.2 F8).
 * Submit the signed result to POST /api/bets/:id/submit (kind "close" is inferred for live bets).
 */
import { z } from "zod";
import { buildClose, closeSchema } from "@/server/bets/close";
import { requireDatabase } from "@/server/db-mode";
import { getDeps } from "@/server/deps";
import { requireAllowedRegion, requireRateLimit } from "@/server/guards";
import { handle, json, readJson } from "@/server/http";

export const maxDuration = 30;

const id = z.string().uuid();

export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireAllowedRegion(request, deps.env);
  requireRateLimit(request, deps.actionLimiter, "close");
  const betId = id.parse((await ctx.params).id);
  const { wallet } = closeSchema.parse(await readJson(request));
  return json(await buildClose(deps, betId, wallet));
});
