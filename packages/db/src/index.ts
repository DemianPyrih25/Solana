/**
 * @before/db: Postgres schema, client and repository (Drizzle, PLAN §7.5).
 *
 * No connection is made at import time.
 * - `getRepository()` / `getDatabase()`: the process-wide store. Postgres when DATABASE_URL is set,
 *   otherwise embedded PGlite (files under <repo>/.data/pglite, in memory under tests), migrated on open.
 * - `openDatabase(config)` + `createRepository(db)`: explicit handles (tests, scripts).
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getDatabase, type EnvSource } from "./client";
import { createRepository, type Repository } from "./repo";
import * as schema from "./schema";

export { schema };
export * from "./schema";
export * from "./client";
export * from "./repo";
export * from "./status";
export * from "./privacy";
export { applyMigrations, rowsOf, type EmbeddedMigration } from "./migrate";
export { MIGRATIONS } from "./migrations.gen";
export type { Db, Schema } from "./types";

/** A postgres-js Drizzle client for an explicit URL (connects lazily, on the first query). */
export function createDb(databaseUrl: string) {
  const client = postgres(databaseUrl, { prepare: false });
  return drizzle(client, { schema });
}

const repos = new WeakMap<object, Repository>();

/** The repository over the process-wide database (see `getDatabase`). */
export async function getRepository(env: EnvSource = process.env): Promise<Repository> {
  const handle = await getDatabase(env);
  let repo = repos.get(handle);
  if (!repo) {
    repo = createRepository(handle.db);
    repos.set(handle, repo);
  }
  return repo;
}
