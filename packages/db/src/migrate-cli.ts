/**
 * `pnpm --filter @before/db db:migrate`: applies pending migrations to the configured database
 * (DATABASE_URL, else the local PGlite store) and exits. Reads the root .env.local.
 * Uses the same embedded migrations and history table as drizzle-kit and the app.
 */
import { DbConfigError, openDatabase, resolveDbConfig } from "./client";

async function main(): Promise<void> {
  const config = resolveDbConfig(process.env);
  const handle = await openDatabase(config.kind === "postgres" ? { ...config, migrate: true } : config);
  try {
    console.log(
      handle.migrated.length > 0
        ? `[db] ${handle.target}: applied ${handle.migrated.join(", ")}`
        : `[db] ${handle.target}: up to date`,
    );
  } finally {
    await handle.close();
  }
}

main().catch((err: unknown) => {
  console.error(`[db] ${err instanceof DbConfigError || err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
