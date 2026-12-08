import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  DbConfigError,
  acquirePgliteLock,
  applyMigrations,
  closeDatabase,
  findRepoRoot,
  getDatabase,
  getRepository,
  openDatabase,
  redactUrl,
  resolveDbConfig,
  rowsOf,
} from "./index";
import { GENERATED_FILE, MIGRATIONS_DIR, renderMigrationsModule } from "./embed-migrations";
import { MIGRATIONS } from "./migrations.gen";

const tmp = mkdtempSync(join(tmpdir(), "before-db-"));
afterAll(async () => {
  await closeDatabase();
  rmSync(tmp, { recursive: true, force: true });
});

describe("resolveDbConfig", () => {
  const cwd = resolve(MIGRATIONS_DIR, "..");

  it("uses Postgres when DATABASE_URL is set; auto-migrate is opt-in", () => {
    expect(resolveDbConfig({ DATABASE_URL: "postgres://u:p@h:5432/db" }, cwd)).toEqual({
      kind: "postgres",
      url: "postgres://u:p@h:5432/db",
      migrate: false,
      poolMax: 5,
    });
    expect(resolveDbConfig({ DATABASE_URL: "postgresql://h/db", DB_AUTO_MIGRATE: "1", DB_POOL_MAX: "2" }, cwd)).toMatchObject({
      migrate: true,
      poolMax: 2,
    });
  });

  it("rejects a non-postgres DATABASE_URL with a clear error", () => {
    expect(() => resolveDbConfig({ DATABASE_URL: "mysql://x" }, cwd)).toThrow(DbConfigError);
  });

  it("falls back to PGlite: memory under tests, <repo>/.data/pglite otherwise", () => {
    expect(resolveDbConfig({ VITEST: "true" }, cwd)).toEqual({ kind: "pglite", dataDir: null });
    expect(resolveDbConfig({ NODE_ENV: "test" }, cwd)).toEqual({ kind: "pglite", dataDir: null });
    expect(resolveDbConfig({ PGLITE_DATA_DIR: "memory" }, cwd)).toEqual({ kind: "pglite", dataDir: null });
    expect(resolveDbConfig({}, cwd)).toEqual({ kind: "pglite", dataDir: resolve(findRepoRoot(cwd), ".data/pglite") });
    expect(resolveDbConfig({ PGLITE_DATA_DIR: "x/y" }, cwd)).toEqual({ kind: "pglite", dataDir: resolve(cwd, "x/y") });
    expect(existsSync(resolve(findRepoRoot(cwd), "pnpm-workspace.yaml"))).toBe(true);
  });

  it("refuses the embedded store on Vercel (it cannot persist there)", () => {
    expect(() => resolveDbConfig({ VERCEL: "1" }, cwd)).toThrow(/DATABASE_URL is not set/);
  });

  it("redacts credentials", () => {
    expect(redactUrl("postgres://user:secret@db.example.com:6543/postgres?sslmode=require")).toBe(
      "postgres://db.example.com:6543/postgres",
    );
  });
});

describe("migrations", () => {
  it("the embedded copy matches drizzle/ (run `pnpm --filter @before/db db:embed` if this fails)", () => {
    expect(readFileSync(GENERATED_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(renderMigrationsModule());
    const onDisk = readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR });
    expect(MIGRATIONS.map((m) => m.hash)).toEqual(onDisk.map((m) => m.hash));
  });

  it("applies once on a fresh PGlite and is a no-op afterwards", async () => {
    const h = await openDatabase({ kind: "pglite", dataDir: null });
    try {
      expect(h.migrated).toEqual(MIGRATIONS.map((m) => m.tag));
      expect(await applyMigrations(h.db, MIGRATIONS)).toEqual([]);
      const tables = rowsOf<{ table_name: string }>(
        await h.db.execute(sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`),
      ).map((r) => r.table_name);
      expect(tables).toEqual([
        "alerts_sent",
        "bet_events",
        "bets",
        "builder_fees",
        "events",
        "markets",
        "ops_incidents",
        "quotes",
        "shares",
        "trader_accounts",
        "users",
      ]);
      const history = rowsOf<{ hash: string }>(await h.db.execute(sql`select hash from drizzle.__drizzle_migrations order by id`));
      expect(history.map((r) => r.hash)).toEqual(MIGRATIONS.map((m) => m.hash));
    } finally {
      await h.close();
    }
  });
});

describe("PGlite on disk", () => {
  it("persists across reopen and holds a single-process lock", async () => {
    const dataDir = join(tmp, "pglite");
    const a = await openDatabase({ kind: "pglite", dataDir });
    await a.db.execute(sql`insert into events (name) values ('visit')`);
    expect(existsSync(`${dataDir}.lock`)).toBe(true);
    await a.close();
    expect(existsSync(`${dataDir}.lock`)).toBe(false);

    const b = await openDatabase({ kind: "pglite", dataDir });
    try {
      expect(b.migrated).toEqual([]);
      const rows = rowsOf<{ n: number }>(await b.db.execute(sql`select count(*)::int as n from events`));
      expect(rows[0]?.n).toBe(1);
    } finally {
      await b.close();
    }
  }, 30_000);

  it("refuses a folder locked by another live process, and clears a stale lock", () => {
    const dataDir = join(tmp, "locked");
    // The parent of this test process is alive for the duration of the test.
    writeFileSync(`${dataDir}.lock`, JSON.stringify({ pid: process.ppid }));
    expect(() => acquirePgliteLock(dataDir)).toThrow(/open in another process/);
    // A pid that cannot exist is stale: the lock is taken over.
    writeFileSync(`${dataDir}.lock`, JSON.stringify({ pid: 2 ** 31 - 2 }));
    const release = acquirePgliteLock(dataDir);
    expect(JSON.parse(readFileSync(`${dataDir}.lock`, "utf8")).pid).toBe(process.pid);
    release();
    expect(existsSync(`${dataDir}.lock`)).toBe(false);
  });
});

describe("getDatabase / getRepository", () => {
  it("shares one in-memory handle per process under vitest", async () => {
    const env = { VITEST: "true" };
    const a = await getDatabase(env);
    expect(a.kind).toBe("pglite");
    expect(a.target).toBe("pglite:memory");
    expect(await getDatabase(env)).toBe(a);
    expect(await getRepository(env)).toBe(await getRepository(env));
  });
});
