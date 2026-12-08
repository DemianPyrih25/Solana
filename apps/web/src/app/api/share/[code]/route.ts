/**
 * GET /api/share/:code: public view of one bet for the share page (PLAN §5.2 F10/F11): question,
 * chance at entry, stake, truncated wallet, live state, live chance now and the "take this bet"
 * prefill. Polled every 5 s by /b/:code.
 */
import { getDeps } from "@/server/deps";
import { handle, json } from "@/server/http";
import { loadShare } from "@/server/share";

export const GET = handle(async (_request: Request, ctx: { params: Promise<{ code: string }> }) => {
  const { code } = await ctx.params;
  return json(await loadShare(getDeps(), code), { headers: { "cache-control": "public, max-age=5" } });
});
