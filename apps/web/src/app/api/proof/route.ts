/**
 * GET /api/proof: every real bet (confirmed on mainnet, with its Solscan-linkable open signature)
 * and live state (PLAN §2 step 7). Canary bets are included and labelled (`isCanary`); demo rows
 * are excluded twice: by the store query and by {@link proofBets}. Public, no login; per-IP rate limited.
 */
import type { ProofResponse } from "@/lib/api-types";
import { proofBets, proofCounts, toProofBet } from "@/server/bets/views";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";

export const GET = handle(async (request: Request) => {
  const deps = getDeps();
  requireRateLimit(request, deps.readLimiter, "proof");
  const bets = proofBets(await deps.store.listBets({ onChainOnly: true, includeCanary: true, includeDemo: false, limit: 1000 }));
  const body: ProofResponse = {
    bets: bets.map(toProofBet),
    counts: proofCounts(bets),
    updatedAt: new Date(deps.now()).toISOString(),
  };
  return json(body, { headers: { "cache-control": "public, max-age=5, s-maxage=5" } });
});
