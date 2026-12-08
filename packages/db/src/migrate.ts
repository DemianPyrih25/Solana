/**
 * Applies the embedded drizzle-kit migrations. Same bookkeeping as drizzle's own migrator
 * (`drizzle.__drizzle_migrations(id, hash, created_at)`; a migration runs when its folderMillis is
 * newer than the last applied one), so it interoperates with `drizzle-kit migrate`.
 *
 * Differences: all pending migrations run in one transaction behind a Postgres advisory lock, so
 * two cold-starting server instances cannot apply the same migration twice.
 */
import { sql } from "drizzle-orm";
import type { Db } from "./types";

export interface EmbeddedMigration {
  tag: string;
  folderMillis: number;
  hash: string;
  /** Statements, split on drizzle-kit's `--> statement-breakpoint`. */
  sql: string[];
}

/** Arbitrary constant key for pg_advisory_xact_lock ("before" migrations). */
const MIGRATION_LOCK_KEY = 0x6265666f;

/** Normalises `db.execute()` results: postgres-js returns an array, PGlite returns `{ rows }`. */
export function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/** Applies pending migrations; returns the tags that were applied (empty when up to date). */
export async function applyMigrations(db: Db, migrations: readonly EmbeddedMigration[]): Promise<string[]> {
  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
    const last = rowsOf<{ created_at: string | number | null }>(
      await tx.execute(sql`SELECT created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at DESC LIMIT 1`),
    )[0];
    const lastMillis = last?.created_at == null ? -Infinity : Number(last.created_at);
    const applied: string[] = [];
    for (const m of migrations) {
      if (m.folderMillis <= lastMillis) continue;
      for (const stmt of m.sql) {
        if (stmt.trim()) await tx.execute(sql.raw(stmt));
      }
      await tx.execute(
        sql`INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES (${m.hash}, ${m.folderMillis})`,
      );
      applied.push(m.tag);
    }
    return applied;
  });
}
