/**
 * The Drizzle database type shared by both drivers (postgres-js for Supabase/Postgres, PGlite for
 * local dev and tests). Repository code only uses the query builder, which is identical for both.
 */
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

export type Schema = typeof schema;
export type Db = PgDatabase<PgQueryResultHKT, Schema>;
