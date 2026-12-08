/**
 * Quote storage with a 15 s TTL (PLAN §4.9 QUOTED, §7.4).
 *
 * Default: `DbQuoteStore`, the `quotes` table of @before/db (Postgres when DATABASE_URL is set,
 * embedded PGlite otherwise), so every serverless instance sees the same quotes. The TTL is checked
 * against the injected clock (`deps.now`), never the database clock. `InMemoryQuoteStore` remains
 * for unit tests and as a drop-in for code that must not touch a database.
 * /api/bets re-quotes from Phoenix anyway (§7.4), so a missing quote is only a "quote expired,
 * re-quote" UX path, never a safety issue.
 */
import { randomUUID } from "node:crypto";
import type { QuoteRow, Repository } from "@before/db";
import { isApiError } from "./http";
import type { QuoteBody } from "./quote";

export interface StoredQuote<T = unknown> {
  id: string;
  createdAt: number;
  expiresAt: number;
  wallet: string | null;
  canary: boolean;
  /** The full quote payload returned to the client (server-computed; never client numbers). */
  payload: T;
}

export interface QuoteStore {
  put<T>(q: Omit<StoredQuote<T>, "id">): Promise<StoredQuote<T>>;
  /** Returns null when unknown or expired. */
  get<T>(id: string): Promise<StoredQuote<T> | null>;
  /** Removes and returns a live quote (single use when building a bet). */
  take<T>(id: string): Promise<StoredQuote<T> | null>;
}

export const newQuoteId = (): string => `q_${randomUUID()}`;

export class InMemoryQuoteStore implements QuoteStore {
  private readonly map = new Map<string, StoredQuote>();
  private puts = 0;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxEntries = 10_000,
  ) {}

  async put<T>(q: Omit<StoredQuote<T>, "id">): Promise<StoredQuote<T>> {
    if (++this.puts % 256 === 0 || this.map.size >= this.maxEntries) this.sweep();
    if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    const stored: StoredQuote<T> = { ...q, id: newQuoteId() };
    this.map.set(stored.id, stored);
    return stored;
  }

  async get<T>(id: string): Promise<StoredQuote<T> | null> {
    const q = this.map.get(id);
    if (!q) return null;
    if (q.expiresAt <= this.now()) {
      this.map.delete(id);
      return null;
    }
    return q as StoredQuote<T>;
  }

  async take<T>(id: string): Promise<StoredQuote<T> | null> {
    const q = await this.get<T>(id);
    if (q) this.map.delete(id);
    return q;
  }

  get size(): number {
    return this.map.size;
  }

  sweep(): void {
    const t = this.now();
    for (const [id, q] of this.map) if (q.expiresAt <= t) this.map.delete(id);
  }
}

/**
 * Maps the server-computed quote body (what POST /api/quote returns) onto the §7.5 `quotes`
 * columns. The whole body is also kept in `params`, so `get()` returns it unchanged.
 */
export function quoteColumns(payload: unknown) {
  const b = payload as Partial<QuoteBody> | null;
  const u = b?.underTheHood;
  if (!b || !b.levels || !b.stake || !b.outcomes || !u?.order || (b.direction !== "up_first" && b.direction !== "down_first")) {
    throw new TypeError("DbQuoteStore: payload is not a quote body (symbol, direction, levels, stake, outcomes, underTheHood)");
  }
  const stopLeg = b.direction === "up_first" ? u.order.lessTrigger : u.order.greaterTrigger;
  return {
    symbol: String(b.symbol),
    direction: b.direction,
    upperTicks: BigInt(b.levels.upper.ticks),
    lowerTicks: BigInt(b.levels.lower.ticks),
    stakeNative: BigInt(b.stake.native),
    mark: Number(b.mark),
    p: Number(b.chance),
    lots: BigInt(u.lots),
    notional: Number(u.notional),
    rWin: Number(b.outcomes.getBackIfTarget),
    rWinMin: Number(b.outcomes.getBackIfTargetAtLeast),
    rLose: Number(b.outcomes.getBackIfStop),
    cost: Number(b.outcomes.feesAndFunding),
    liqEst: Number(u.liquidationAtWorstFill),
    liqStress: Number(u.liquidationAfterStress),
    slExecTicks: BigInt(stopLeg.executionPriceInTicks),
  };
}

function toStored<T>(row: QuoteRow): StoredQuote<T> {
  return {
    id: row.id,
    createdAt: row.createdAt.getTime(),
    expiresAt: row.expiresAt.getTime(),
    wallet: row.wallet,
    canary: row.canary,
    payload: row.params as T,
  };
}

const isNotConfigured = (err: unknown) => isApiError(err) && err.code === "NOT_CONFIGURED";

/**
 * Postgres/PGlite-backed QuoteStore (`quotes` table). Purges long-expired, unreferenced quotes now
 * and then. When the database is not configured or not available (NOT_CONFIGURED, e.g. a deploy
 * without DATABASE_URL, or the local PGlite folder held by the seed script), quoting keeps working
 * on an in-memory fallback: a quote is never a safety input (/api/bets re-quotes, §7.4).
 */
export class DbQuoteStore implements QuoteStore {
  private puts = 0;
  private warned = false;

  constructor(
    private readonly repo: () => Promise<Repository>,
    private readonly now: () => number = Date.now,
    /** Expired quotes are kept this long (debugging, "quote expired" analytics) before purging. */
    private readonly purgeGraceMs = 60 * 60_000,
    private readonly fallback: QuoteStore = new InMemoryQuoteStore(now),
  ) {}

  /** The repository, or null (after one warning) when the database is not configured. */
  private async repoOrNull(): Promise<Repository | null> {
    try {
      return await this.repo();
    } catch (err) {
      if (!isNotConfigured(err)) throw err;
      if (!this.warned) {
        this.warned = true;
        console.warn(`[quotes] database unavailable, using in-memory quotes: ${(err as Error).message}`);
      }
      return null;
    }
  }

  async put<T>(q: Omit<StoredQuote<T>, "id">): Promise<StoredQuote<T>> {
    const repo = await this.repoOrNull();
    if (!repo) return this.fallback.put(q);
    const row = await repo.createQuote({
      id: newQuoteId(),
      ...quoteColumns(q.payload),
      wallet: q.wallet,
      canary: q.canary,
      params: q.payload,
      createdAt: new Date(q.createdAt),
      expiresAt: new Date(q.expiresAt),
    });
    if (++this.puts % 256 === 0) {
      repo.purgeExpiredQuotes(new Date(this.now()), this.purgeGraceMs).catch((err: unknown) => console.warn("[quotes] purge failed", err));
    }
    return { ...q, id: row.id };
  }

  async get<T>(id: string): Promise<StoredQuote<T> | null> {
    const repo = await this.repoOrNull();
    if (!repo) return this.fallback.get<T>(id);
    const row = await repo.getQuote(id, new Date(this.now()));
    return row ? toStored<T>(row) : this.fallback.get<T>(id);
  }

  async take<T>(id: string): Promise<StoredQuote<T> | null> {
    const repo = await this.repoOrNull();
    if (!repo) return this.fallback.take<T>(id);
    const row = await repo.takeQuote(id, new Date(this.now()));
    return row ? toStored<T>(row) : this.fallback.take<T>(id);
  }
}
