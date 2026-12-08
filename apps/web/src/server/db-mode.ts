/**
 * The database switch: the one place that decides whether this process uses a database at all.
 *
 *   dbMode(env) = "off"      when DATABASE_URL is unset
 *                            AND real bets are disabled (NEXT_PUBLIC_REAL_BETS unset/false)
 *                            AND this is a deploy (VERCEL set, or NODE_ENV=production, incl. a local `next start`)
 *               = "postgres" when DATABASE_URL is set
 *               = "pglite"   otherwise (local `pnpm dev` and tests: the embedded store, unchanged)
 *
 * "off" is the demo-only hackathon deploy: nothing ever connects (no Postgres, no PGlite), the cron
 * is a no-op, and every DB-dependent route degrades to its honest empty state:
 *
 * - markets, candles, price paths and POST /api/quote work as always (quotes are kept in memory for
 *   their 15 s TTL; the numbers are the same, only persistence is skipped);
 * - /api/proof, /api/proof/exists, /api/feed, /api/stats and /leaderboard read an empty bet list
 *   ({@link OffBetStore}): "no real bets yet", exactly what an empty database shows;
 * - /b/[code], /api/share/[code] → not found; /api/og/[code] → the generic card;
 * - POST /api/events is accepted and dropped (202 {accepted: 0}), so the UI never sees a 5xx;
 * - the real-bet routes (POST /api/bets, /api/bets/[id]/*, /api/me/*, /api/attest, /api/onboard)
 *   answer 503 {error: {code: "REAL_BETS_DISABLED"}} ({@link requireDatabase}); the UI can't
 *   reach them while real bets are off. That guard checks the real-bets flag first, so with
 *   NEXT_PUBLIC_REAL_BETS unset those routes are closed in every mode, database or not;
 * - GET /api/cron/reconcile → 200 {ok: true, skipped: "no database"} (CRON_SECRET still checked when set).
 *
 * Turning real bets on (NEXT_PUBLIC_REAL_BETS=1) without DATABASE_URL on Vercel is not "off": the db
 * client refuses with a clear NOT_CONFIGURED error, because real bets must be recorded.
 */
import type { EnvSource } from "@before/db";
import { realBetsFrom } from "@/lib/session/real-bets";
import { dataStoreKind } from "./data";
import { ApiError } from "./http";

export type DbMode = "postgres" | "pglite" | "off";

const truthy = (v: string | undefined) => ["1", "true", "yes", "on"].includes((v ?? "").trim().toLowerCase());

/** Which database this process uses, or "off" for the demo-only deploy (see the file comment). Pure. */
export function dbMode(env: EnvSource = process.env): DbMode {
  const hasUrl = Boolean(env["DATABASE_URL"]?.trim());
  const deployed = truthy(env["VERCEL"]) || env["NODE_ENV"] === "production";
  if (!hasUrl && !realBetsFrom(env["NEXT_PUBLIC_REAL_BETS"]) && deployed) return "off";
  return dataStoreKind(env);
}

export const REAL_BETS_DISABLED_MESSAGE = "Real bets are not enabled on this deployment. Try the demo meanwhile.";

export function realBetsDisabled(): ApiError {
  return new ApiError(503, "REAL_BETS_DISABLED", REAL_BETS_DISABLED_MESSAGE);
}

/**
 * First line of every real-bet route: a clean 503 REAL_BETS_DISABLED while real bets are off
 * (NEXT_PUBLIC_REAL_BETS unset, server-side, whatever DATABASE_URL says) or there is no database.
 */
export function requireDatabase(d: { dbMode: DbMode; env: { realBets: boolean } }): void {
  if (!d.env.realBets) throw realBetsDisabled();
  if (d.dbMode === "off") throw realBetsDisabled();
}
