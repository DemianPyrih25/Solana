/**
 * GET /api/cron/reconcile: the 1-minute job (PLAN §7.6, D14). Settlement for every wallet with a
 * pending or live bet, watchdog states (NEAR_*, TRIGGER_STUCK, LIQ_RISK, LONG_OPEN), PENDING_UNKNOWN
 * resolution. Secret-protected (`Authorization: Bearer $CRON_SECRET`, as Vercel Cron sends).
 * Without a database (dbMode "off", demo-only deploy) there is nothing to reconcile: 200
 * {ok: true, skipped: "no database"}, still behind the secret when CRON_SECRET is set.
 */
import { reconcileAll } from "@/server/bets/reconcile";
import { getDeps } from "@/server/deps";
import { requireCronSecret } from "@/server/guards";
import { handle, json } from "@/server/http";

export const maxDuration = 60;

export const GET = handle(async (request: Request) => {
  const deps = getDeps();
  if (deps.dbMode === "off") {
    if (deps.env.cronSecret) requireCronSecret(request, deps.env);
    return json({ ok: true, skipped: "no database", at: new Date(deps.now()).toISOString() });
  }
  requireCronSecret(request, deps.env);
  const report = await reconcileAll(deps, { maxWallets: 200, concurrency: 4 });
  return json({ ok: true, ...report, store: deps.store.kind, at: new Date(deps.now()).toISOString() });
});
