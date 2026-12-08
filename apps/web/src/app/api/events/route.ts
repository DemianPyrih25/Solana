/**
 * POST /api/events: analytics events from the UI (PLAN §12). One event or {events: [...]} (≤ 25).
 * Allow-listed names only; no geo gate (simulation-mode visitors are counted too). Rate-limited.
 * Without a database (dbMode "off") events are validated and dropped: 202 {accepted: 0}.
 */
import { eventsBodySchema } from "@/server/analytics";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle, json, readJson } from "@/server/http";

export const POST = handle(async (request: Request) => {
  const deps = getDeps();
  requireRateLimit(request, deps.quoteLimiter, "events");
  const body = eventsBodySchema.parse(await readJson(request));
  const list = "events" in body ? body.events : [body];
  const now = deps.now();
  const accepted = await deps.store.insertAnalytics(
    list.map((e) => ({
      name: e.name,
      wallet: e.wallet ?? null,
      session: e.session ?? null,
      props: e.props ?? null,
      // Client clocks are not trusted beyond ±1 h.
      at: e.at && Math.abs(Date.parse(e.at) - now) < 3_600_000 ? new Date(e.at) : new Date(now),
    })),
  );
  return json({ accepted }, { status: 202 });
});
