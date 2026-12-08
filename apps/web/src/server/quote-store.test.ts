import { describe, expect, it } from "vitest";
import { InMemoryQuoteStore } from "./quote-store";

describe("InMemoryQuoteStore", () => {
  it("returns quotes until they expire, then null", async () => {
    let now = 1_000;
    const store = new InMemoryQuoteStore(() => now);
    const q = await store.put({ createdAt: now, expiresAt: now + 15_000, wallet: null, canary: false, payload: { a: 1 } });
    expect(q.id).toMatch(/^q_[0-9a-f-]{36}$/);
    expect(await store.get(q.id)).toMatchObject({ payload: { a: 1 } });
    now += 14_999;
    expect(await store.get(q.id)).not.toBeNull();
    now += 1;
    expect(await store.get(q.id)).toBeNull();
    expect(store.size).toBe(0);
  });

  it("take() is single use", async () => {
    const store = new InMemoryQuoteStore(() => 0);
    const q = await store.put({ createdAt: 0, expiresAt: 10, wallet: "w", canary: true, payload: null });
    expect(await store.take(q.id)).not.toBeNull();
    expect(await store.take(q.id)).toBeNull();
  });

  it("bounds memory by evicting the oldest entry", async () => {
    const store = new InMemoryQuoteStore(() => 0, 3);
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push((await store.put({ createdAt: 0, expiresAt: 100, wallet: null, canary: false, payload: i })).id);
    expect(store.size).toBe(3);
    expect(await store.get(ids[0]!)).toBeNull();
    expect(await store.get(ids[4]!)).not.toBeNull();
  });
});

describe("DbQuoteStore (quotes table, @before/db on in-memory PGlite)", () => {
  // Imported lazily so the in-memory tests above never open a database.
  async function setup(now: () => number) {
    const { openDatabase, createRepository } = await import("@before/db");
    const { DbQuoteStore } = await import("./quote-store");
    const { createFixtureReader, FIXTURE_NOW_MS } = await import("./__fixtures__/reader");
    const { createMarketService } = await import("./markets");
    const { buildQuote, quoteRequestSchema } = await import("./quote");
    const handle = await openDatabase({ kind: "pglite", dataDir: null });
    const repo = createRepository(handle.db);
    const store = new DbQuoteStore(async () => repo, now);
    const snapshot = await createMarketService(createFixtureReader(), () => FIXTURE_NOW_MS).snapshot("SOL");
    const input = quoteRequestSchema.parse({ symbol: "SOL", direction: "up_first", upper: 64.11, lower: 58.01, stake: 10 });
    const body = buildQuote(snapshot, input, { canary: false, now: FIXTURE_NOW_MS });
    return { handle, repo, store, body };
  }

  it("stores the quote in §7.5 columns, returns the payload unchanged, and honours the injected clock", async () => {
    let now = 1_000_000;
    const { handle, repo, store, body } = await setup(() => now);
    try {
      const q = await store.put({ createdAt: now, expiresAt: now + 15_000, wallet: "w1", canary: true, payload: body });
      expect(q.id).toMatch(/^q_[0-9a-f-]{36}$/);
      const row = await repo.getQuoteRecord(q.id);
      expect(row).toMatchObject({
        symbol: "SOL",
        direction: "up_first",
        upperTicks: BigInt(body.levels.upper.ticks),
        lowerTicks: BigInt(body.levels.lower.ticks),
        stakeNative: 10_000_000n,
        p: body.chance,
        rWin: body.outcomes.getBackIfTarget,
        rLose: body.outcomes.getBackIfStop,
        lots: BigInt(body.underTheHood.lots),
        slExecTicks: BigInt(body.underTheHood.order.lessTrigger.executionPriceInTicks),
        canary: true,
        wallet: "w1",
      });
      const got = await store.get<typeof body>(q.id);
      expect(got).toEqual({ id: q.id, createdAt: 1_000_000, expiresAt: 1_015_000, wallet: "w1", canary: true, payload: body });
      now += 15_000;
      expect(await store.get(q.id)).toBeNull();
      now -= 1;
      expect(await store.take(q.id)).not.toBeNull();
      expect(await store.take(q.id)).toBeNull();
    } finally {
      await handle.close();
    }
  }, 30_000);

  it("rejects payloads that are not quote bodies", async () => {
    const { handle, store } = await setup(() => 0);
    try {
      await expect(store.put({ createdAt: 0, expiresAt: 10, wallet: null, canary: false, payload: { a: 1 } })).rejects.toThrow(/not a quote body/);
    } finally {
      await handle.close();
    }
  }, 30_000);
});

describe("DbQuoteStore fallback", () => {
  it("keeps quoting in memory when the database is not configured (503 NOT_CONFIGURED)", async () => {
    const { DbQuoteStore } = await import("./quote-store");
    const { ApiError } = await import("./http");
    let now = 0;
    const store = new DbQuoteStore(async () => {
      throw new ApiError(503, "NOT_CONFIGURED", "DATABASE_URL is not set");
    }, () => now);
    const q = await store.put({ createdAt: 0, expiresAt: 15_000, wallet: null, canary: false, payload: { any: "shape" } });
    expect((await store.get(q.id))?.payload).toEqual({ any: "shape" });
    now = 15_000;
    expect(await store.get(q.id)).toBeNull();
  });

  it("other database errors still surface", async () => {
    const { DbQuoteStore } = await import("./quote-store");
    const store = new DbQuoteStore(async () => {
      throw new Error("boom");
    });
    await expect(store.get("q_x")).rejects.toThrow("boom");
  });
});
