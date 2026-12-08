/**
 * POST /api/bets/:id/submit {signature} | {signedTx} [kind] (PLAN §7.3 submit path, D10).
 * Phantom posts the signAndSendTransaction signature; other wallets post the signed tx and the
 * server relays it, rebroadcasting every 2 s until confirmed or the blockhash expires.
 */
import { z } from "zod";
import { submitBet, submitSchema } from "@/server/bets/submit";
import { requireDatabase } from "@/server/db-mode";
import { getDeps } from "@/server/deps";
import { requireAllowedRegion, requireRateLimit } from "@/server/guards";
import { handle, json, readJson } from "@/server/http";

export const maxDuration = 60;

const id = z.string().uuid();

export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const deps = getDeps();
  requireDatabase(deps);
  requireAllowedRegion(request, deps.env);
  requireRateLimit(request, deps.actionLimiter, "submit");
  const betId = id.parse((await ctx.params).id);
  const input = submitSchema.parse(await readJson(request));
  return json(await submitBet(deps, betId, input));
});
