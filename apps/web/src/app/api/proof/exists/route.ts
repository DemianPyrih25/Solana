/**
 * GET /api/proof/exists → `{ realBets: boolean }` (user fix #7): true once at least one real bet is
 * on mainnet, by the same rule as GET /api/proof ({@link proofBets}: confirmed on chain with an
 * open signature, never demo; canary bets count, they are real mainnet bets). The site chrome
 * shows its Proof / Leaderboard links only then (lib/hooks/use-real-bets-exist.ts).
 */
import { proofBets } from "@/server/bets/views";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";
import type { ProofExistsResponse } from "@/lib/hooks/use-real-bets-exist";

export const GET = handle(async (request: Request) => {
  requireRateLimit(request, getDeps().readLimiter, "proof-exists");
  const bets = await getDeps().store.listBets({ onChainOnly: true, includeCanary: true, includeDemo: false, limit: 50 });
  const body: ProofExistsResponse = { realBets: proofBets(bets).length > 0 };
  return json(body, { headers: { "cache-control": "public, max-age=30, s-maxage=30" } });
});
