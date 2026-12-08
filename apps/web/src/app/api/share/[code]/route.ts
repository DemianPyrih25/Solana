/**
 * GET /api/share/:code: public view of one bet for the share page (PLAN §5.2 F10/F11): question,
 * chance at entry, stake, truncated wallet, live state, live chance now and the "take this bet"
 * prefill. Polled every 5 s by /b/:code. Per-IP rate limited.
 */
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json } from "@/server/http";
import { loadShare } from "@/server/share";

export const GET = handle(async (request: Request, ctx: { params: Promise<{ code: string }> }) => {
  const deps = getDeps();
  requireRateLimit(request, deps.readLimiter, "share");
  const { code } = await ctx.params;
  return json(await loadShare(deps, code), { headers: { "cache-control": "public, max-age=5, s-maxage=5" } });
});
