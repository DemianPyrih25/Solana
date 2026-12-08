/**
 * Picks the BetStore for this process. See ./store.ts for the contract.
 *
 * - Default: DbBetStore over @before/db: Postgres when DATABASE_URL is set, otherwise the embedded
 *   PGlite store under <repo>/.data/pglite (persists across dev restarts, migrated on first use).
 * - Tests (vitest / NODE_ENV=test) and BET_STORE=memory: the in-memory store (lost on restart).
 */
import { createDataAccessor, dataStoreKind } from "../data";
import type { ServerEnv } from "../env";
import { DbBetStore } from "./db-store";
import { InMemoryBetStore, type BetStore } from "./store";

let warned = false;

export function createDefaultBetStore(_env: ServerEnv, now: () => number = Date.now): BetStore {
  const isTest = process.env["NODE_ENV"] === "test" || Boolean(process.env["VITEST"]);
  if (isTest) return new InMemoryBetStore(now);
  if (process.env["BET_STORE"]?.trim().toLowerCase() === "memory") {
    if (!warned) {
      warned = true;
      console.warn("[before] bet store: in-memory (BET_STORE=memory; bets are lost on restart; not for production).");
    }
    return new InMemoryBetStore(now);
  }
  return new DbBetStore(createDataAccessor(), dataStoreKind(), now);
}
