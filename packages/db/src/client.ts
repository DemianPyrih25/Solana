/**
 * Database client: Postgres (postgres-js) when DATABASE_URL is set, otherwise an embedded
 * Postgres-compatible store (PGlite) for local dev and tests. Nothing connects at import time.
 *
 * | Env                         | Store                                                     |
 * |-----------------------------|-----------------------------------------------------------|
 * | DATABASE_URL=postgres://…   | Postgres (Supabase). Migrations: `pnpm --filter @before/db db:migrate`, or DB_AUTO_MIGRATE=1 |
 * | PGLITE_DATA_DIR=memory      | PGlite in memory (default under vitest / NODE_ENV=test)   |
 * | PGLITE_DATA_DIR=<path>      | PGlite files at <path>                                    |
 * | (nothing)                   | PGlite files at <repo>/.data/pglite (gitignored)          |
 *
 * PGlite always applies pending migrations on open. A PGlite data folder can only be open in one
 * process at a time (e.g. `pnpm dev` OR the seed script); a lock file next to it enforces that
 * with a clear error instead of a corrupted database.
 */
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { applyMigrations } from "./migrate";
import { MIGRATIONS } from "./migrations.gen";
import * as schema from "./schema";
import type { Db } from "./types";

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type DbConfig =
  | { kind: "postgres"; url: string; migrate: boolean; poolMax: number }
  /** dataDir null = in memory. */
  | { kind: "pglite"; dataDir: string | null };

export interface Database {
  db: Db;
  kind: DbConfig["kind"];
  /** Human-readable target without credentials, for logs and errors. */
  target: string;
  /** Migration tags applied when this handle was opened. */
  migrated: string[];
  close(): Promise<void>;
}

/** Thrown for configuration problems the operator must fix (message says how). */
export class DbConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbConfigError";
  }
}

/** Repo root = nearest ancestor of `from` holding pnpm-workspace.yaml (falls back to `from`). */
export function findRepoRoot(from: string = process.cwd()): string {
  // turbopackIgnore: runtime-only paths; keeps Next from tracing the whole repo into the server bundle.
  let dir = resolve(/*turbopackIgnore: true*/ from);
  for (;;) {
    if (existsSync(resolve(/*turbopackIgnore: true*/ dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(/*turbopackIgnore: true*/ from);
    dir = parent;
  }
}

export const DEFAULT_PGLITE_DIR = ".data/pglite";

const truthy = (v: string | undefined) => ["1", "true", "yes", "on"].includes((v ?? "").trim().toLowerCase());

/** Decides which store to use from env. Pure: never touches the network or the file system. */
export function resolveDbConfig(env: EnvSource = process.env, cwd: string = process.cwd()): DbConfig {
  const url = env["DATABASE_URL"]?.trim();
  if (url) {
    if (!/^postgres(ql)?:\/\//i.test(url)) {
      throw new DbConfigError("DATABASE_URL must be a postgres:// or postgresql:// connection string.");
    }
    const poolMax = Number.parseInt(env["DB_POOL_MAX"] ?? "", 10);
    return { kind: "postgres", url, migrate: truthy(env["DB_AUTO_MIGRATE"]), poolMax: poolMax > 0 ? poolMax : 5 };
  }
  if (truthy(env["VERCEL"])) {
    throw new DbConfigError(
      "DATABASE_URL is not set. On Vercel the embedded PGlite store cannot persist: set DATABASE_URL to the Supabase Postgres connection string.",
    );
  }
  const raw = env["PGLITE_DATA_DIR"]?.trim();
  if (raw === "memory" || raw === "memory://") return { kind: "pglite", dataDir: null };
  if (raw) return { kind: "pglite", dataDir: isAbsolute(raw) ? raw : resolve(/*turbopackIgnore: true*/ cwd, raw) };
  if (env["VITEST"] || env["NODE_ENV"] === "test") return { kind: "pglite", dataDir: null };
  return { kind: "pglite", dataDir: resolve(/*turbopackIgnore: true*/ findRepoRoot(cwd), DEFAULT_PGLITE_DIR) };
}

/** Strips credentials from a connection string for display. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`;
  } catch {
    return "postgres://<invalid url>";
  }
}

// ------------------------------------------------------------------ PGlite lock

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Takes `<dataDir>.lock`. Throws DbConfigError when another live process holds it. */
export function acquirePgliteLock(dataDir: string): () => void {
  const lockPath = `${dataDir}.lock`;
  mkdirSync(dirname(lockPath), { recursive: true });
  const write = () => writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: "wx" });
  try {
    write();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    let pid = NaN;
    try {
      pid = Number((JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: unknown }).pid);
    } catch {
      /* unreadable lock = stale */
    }
    if (Number.isInteger(pid) && pid !== process.pid && isAlive(pid)) {
      throw new DbConfigError(
        `The local database ${dataDir} is open in another process (pid ${pid}, usually \`pnpm dev\`). ` +
          "Stop that process first, or point PGLITE_DATA_DIR at another folder (or 'memory').",
      );
    }
    unlinkSync(lockPath);
    write();
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      const held = JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: unknown };
      if (held.pid === process.pid) unlinkSync(lockPath);
    } catch {
      /* already gone */
    }
  };
  process.once("exit", release);
  return release;
}

// ------------------------------------------------------------------ open

/** Opens a database for `config`. PGlite migrates on open; Postgres only when `migrate` is set. */
export async function openDatabase(config: DbConfig): Promise<Database> {
  if (config.kind === "postgres") {
    const client = postgres(config.url, { prepare: false, max: config.poolMax, onnotice: () => {} });
    const db = drizzlePostgres(client, { schema }) as unknown as Db;
    let migrated: string[] = [];
    try {
      if (config.migrate) migrated = await applyMigrations(db, MIGRATIONS);
    } catch (err) {
      await client.end({ timeout: 1 });
      throw err;
    }
    return { db, kind: "postgres", target: redactUrl(config.url), migrated, close: () => client.end({ timeout: 5 }) };
  }

  const release = config.dataDir ? acquirePgliteLock(config.dataDir) : () => {};
  let client: PGlite | undefined;
  try {
    if (config.dataDir) mkdirSync(config.dataDir, { recursive: true });
    client = config.dataDir ? await PGlite.create(config.dataDir) : await PGlite.create();
    const db = drizzlePglite(client, { schema }) as unknown as Db;
    const migrated = await applyMigrations(db, MIGRATIONS);
    const pg = client;
    return {
      db,
      kind: "pglite",
      target: config.dataDir ? `pglite:${config.dataDir}` : "pglite:memory",
      migrated,
      close: async () => {
        try {
          await pg.close();
        } finally {
          release();
        }
      },
    };
  } catch (err) {
    await client?.close().catch(() => {});
    release();
    throw err;
  }
}

// ------------------------------------------------------------------ shared handle

const g = globalThis as typeof globalThis & { __beforeDb?: { key: string; handle: Promise<Database> } };

function configKey(c: DbConfig): string {
  return c.kind === "postgres" ? `postgres:${c.url}` : `pglite:${c.dataDir ?? "memory"}`;
}

/**
 * The process-wide database (one per config, survives Next dev hot reloads). The first call opens
 * it (and migrates PGlite); a failed open is not cached, so the next call retries.
 */
export function getDatabase(env: EnvSource = process.env): Promise<Database> {
  const config = resolveDbConfig(env);
  const key = configKey(config);
  if (g.__beforeDb?.key !== key) {
    const previous = g.__beforeDb?.handle;
    const handle = (async () => {
      // A different config replaces the old handle (tests, env change in dev): close it first so a
      // PGlite folder lock is released before it might be re-taken.
      if (previous) await previous.then((d) => d.close()).catch(() => {});
      const opened = await openDatabase(config);
      if (opened.migrated.length > 0) console.info(`[db] ${opened.target}: applied ${opened.migrated.join(", ")}`);
      return opened;
    })();
    g.__beforeDb = { key, handle };
    handle.catch(() => {
      if (g.__beforeDb?.handle === handle) delete g.__beforeDb;
    });
  }
  return g.__beforeDb!.handle;
}

/** Closes and forgets the shared handle (tests, scripts). */
export async function closeDatabase(): Promise<void> {
  const current = g.__beforeDb;
  delete g.__beforeDb;
  if (current) await current.handle.then((d) => d.close()).catch(() => {});
}
