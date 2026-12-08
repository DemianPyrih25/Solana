/**
 * Access to the @before/db repository from route handlers (PLAN §7.5).
 *
 * Postgres when DATABASE_URL is set; otherwise the embedded PGlite store (files under
 * <repo>/.data/pglite in dev, in memory under vitest), migrated on first use. Nothing connects at
 * import time. Configuration problems surface as a 503 NOT_CONFIGURED with the operator-facing
 * reason (outside production) instead of an anonymous 500.
 * A demo-only deploy (no DATABASE_URL, real bets off) never gets here: see dbMode() in ./db-mode.ts.
 */
import { DbConfigError, getRepository, resolveDbConfig, type EnvSource, type Repository } from "@before/db";
import { ApiError } from "./http";

export type DataAccessor = () => Promise<Repository>;

/** Which store `createDataAccessor(env)` will open, without opening it. */
export function dataStoreKind(env: EnvSource = process.env): "postgres" | "pglite" {
  try {
    return resolveDbConfig(env).kind;
  } catch {
    return "postgres";
  }
}

export function createDataAccessor(env: EnvSource = process.env): DataAccessor {
  return async () => {
    try {
      return await getRepository(env);
    } catch (err) {
      if (err instanceof DbConfigError) {
        console.error(`[db] ${err.message}`);
        const exposed = env["NODE_ENV"] !== "production";
        throw new ApiError(503, "NOT_CONFIGURED", exposed ? `Database unavailable: ${err.message}` : "The database is not available right now.");
      }
      throw err;
    }
  };
}

/** Dev only: BEFORE_SHOW_DEMO=1 includes seed rows (always flagged isDemo) in public lists. */
export function showDemoRows(env: EnvSource = process.env): boolean {
  return env["NODE_ENV"] !== "production" && ["1", "true", "yes", "on"].includes((env["BEFORE_SHOW_DEMO"] ?? "").trim().toLowerCase());
}
