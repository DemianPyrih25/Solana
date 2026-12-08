/**
 * The database switch (./db-mode.ts) and every route in dbMode "off" (demo-only deploy: no
 * DATABASE_URL, real bets disabled, on Vercel or NODE_ENV=production). Route handlers are called
 * directly, backed by the Phoenix fixtures, like ./routes.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as attestPOST, GET as attestGET } from "@/app/api/attest/route";
import { POST as closePOST } from "@/app/api/bets/[id]/close/route";
import { POST as submitPOST } from "@/app/api/bets/[id]/submit/route";
import { POST as betsPOST } from "@/app/api/bets/route";
import { GET as cronGET } from "@/app/api/cron/reconcile/route";
import { POST as eventsPOST } from "@/app/api/events/route";
import { GET as feedGET } from "@/app/api/feed/route";
import { GET as candlesGET } from "@/app/api/markets/[symbol]/candles/route";
import { GET as marketsGET } from "@/app/api/markets/route";
import { GET as meBalanceGET } from "@/app/api/me/balance/route";
import { GET as meBetsGET } from "@/app/api/me/bets/route";
import { POST as onboardPOST } from "@/app/api/onboard/route";
import { GET as proofExistsGET } from "@/app/api/proof/exists/route";
import { GET as proofGET } from "@/app/api/proof/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import { GET as shareGET } from "@/app/api/share/[code]/route";
import { GET as statsGET } from "@/app/api/stats/route";
import type { ApiErrorBody, CandlesResponse, FeedResponse, MarketsResponse, ProofResponse, QuoteResponse, StatsResponse } from "@/lib/api-types";
import type { ProofExistsResponse } from "@/lib/hooks/use-real-bets-exist";
import { createFixtureReader, FIXTURE_NOW_MS } from "./__fixtures__/reader";
import { OffBetStore } from "./bets/off-store";
import type { BetStore } from "./bets/store";
import { dbMode, requireDatabase } from "./db-mode";
import { createDeps, resetDeps, setDepsForTesting, type ServerDeps } from "./deps";
import { readServerEnv } from "./env";
import { isApiError } from "./http";
import { InMemoryQuoteStore } from "./quote-store";
import { loadShare } from "./share";

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const BASE = "http://localhost/api";
const SECRET = "s3cret";

describe("dbMode()", () => {
  it('"off" only on a deploy (VERCEL or NODE_ENV=production) without DATABASE_URL and with real bets disabled', () => {
    expect(dbMode({ VERCEL: "1" })).toBe("off");
    expect(dbMode({ NODE_ENV: "production" })).toBe("off");
    expect(dbMode({ VERCEL: "1", NODE_ENV: "production", DATABASE_URL: "  ", NEXT_PUBLIC_REAL_BETS: "" })).toBe("off");
    expect(dbMode({ VERCEL: "1", NEXT_PUBLIC_REAL_BETS: "0" })).toBe("off");
  });

  it("a DATABASE_URL always wins: postgres", () => {
    expect(dbMode({ VERCEL: "1", DATABASE_URL: "postgres://u:p@db.example:6543/postgres" })).toBe("postgres");
    expect(dbMode({ NODE_ENV: "production", DATABASE_URL: "postgresql://x/y", NEXT_PUBLIC_REAL_BETS: "1" })).toBe("postgres");
  });

  it("real bets on keep the database on (on Vercel without DATABASE_URL the db client then refuses clearly)", () => {
    for (const v of ["1", "true", "yes", "on", " ON "]) {
      expect(dbMode({ VERCEL: "1", NEXT_PUBLIC_REAL_BETS: v })).not.toBe("off");
    }
    expect(dbMode({ NODE_ENV: "production", NEXT_PUBLIC_REAL_BETS: "1" })).toBe("pglite");
  });

  it("local dev and tests keep the embedded PGlite store", () => {
    expect(dbMode({})).toBe("pglite");
    expect(dbMode({ NODE_ENV: "development" })).toBe("pglite");
    expect(dbMode({ NODE_ENV: "test", VITEST: "true" })).toBe("pglite");
    expect(dbMode({ VERCEL: "0" })).toBe("pglite");
  });

  it("requireDatabase: 503 REAL_BETS_DISABLED when off, with real bets on", () => {
    const on = { realBets: true };
    expect(() => requireDatabase({ dbMode: "pglite", env: on })).not.toThrow();
    expect(() => requireDatabase({ dbMode: "postgres", env: on })).not.toThrow();
    try {
      requireDatabase({ dbMode: "off", env: on });
      expect.unreachable();
    } catch (err) {
      expect(isApiError(err) && err.status === 503 && err.code === "REAL_BETS_DISABLED").toBe(true);
    }
  });

  it("requireDatabase: the real-bets flag is checked first, whatever the database", () => {
    for (const dbMode of ["pglite", "postgres", "off"] as const) {
      try {
        requireDatabase({ dbMode, env: { realBets: false } });
        expect.unreachable();
      } catch (err) {
        expect(isApiError(err) && err.status === 503 && err.code === "REAL_BETS_DISABLED", dbMode).toBe(true);
      }
    }
    expect(readServerEnv({}).realBets).toBe(false);
    expect(readServerEnv({ NEXT_PUBLIC_REAL_BETS: "1" }).realBets).toBe(true);
  });
});

describe("createDeps() picks the off wiring from process.env", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("VERCEL=1 without DATABASE_URL: no database accessor, in-memory quotes, empty bet store", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_REAL_BETS", "");
    const d = createDeps({ phoenix: createFixtureReader(), env: readServerEnv({ NODE_ENV: "test" }) });
    expect(d.dbMode).toBe("off");
    expect(d.store).toBeInstanceOf(OffBetStore);
    expect(d.quotes).toBeInstanceOf(InMemoryQuoteStore);
    await expect(d.data()).rejects.toMatchObject({ status: 503, code: "REAL_BETS_DISABLED" });
  });

  it("local dev/tests (no VERCEL, not production) are unchanged", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("DATABASE_URL", "");
    const d = createDeps({ phoenix: createFixtureReader(), env: readServerEnv({ NODE_ENV: "test" }) });
    expect(d.dbMode).toBe("pglite");
    expect(d.store.kind).not.toBe("off");
  });
});

describe("OffBetStore", () => {
  it("reads are empty, analytics are dropped, writes are refused with REAL_BETS_DISABLED", async () => {
    const s: BetStore = new OffBetStore();
    expect(s.kind).toBe("off");
    expect(await s.listBets()).toEqual([]);
    expect(await s.getBet("x")).toBeNull();
    expect(await s.getBetByCode("abcdefgh")).toBeNull();
    expect(await s.getQuote("q_x")).toBeNull();
    expect(await s.getAttestation(WALLET)).toBeNull();
    expect(await s.getTraderAccount(WALLET)).toBeNull();
    expect(await s.walletsWithStatuses(["OPEN"])).toEqual([]);
    expect(await s.listEvents("x")).toEqual([]);
    expect(await s.listIncidents()).toEqual([]);
    expect(await s.insertAnalytics([{ name: "visit", wallet: null, session: null, props: null, at: new Date() }])).toBe(0);
    await expect(s.appendEvent({ betId: "x", type: "t" })).rejects.toMatchObject({ status: 503, code: "REAL_BETS_DISABLED" });
    await expect(s.updateBet("x", { status: "OPEN" })).rejects.toMatchObject({ code: "REAL_BETS_DISABLED" });
  });
});

// ------------------------------------------------------------------ routes in "off" mode

let now = FIXTURE_NOW_MS;
let deps: ServerDeps;

function setupOff(env: Record<string, string> = {}) {
  deps = setDepsForTesting({
    dbMode: "off",
    phoenix: createFixtureReader(),
    now: () => now,
    env: readServerEnv({ NODE_ENV: "production", VERCEL: "1", GEO_ALLOW_UNKNOWN: "1", CRON_SECRET: SECRET, ...env }),
  });
}

beforeEach(() => {
  now = FIXTURE_NOW_MS;
  setupOff();
});
afterEach(() => resetDeps());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${BASE}${path}`, { headers });
const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function read<T>(res: Response, status: number): Promise<T> {
  const body = (await res.json()) as T;
  expect(res.status, JSON.stringify(body)).toBe(status);
  return body;
}

const solQuote = { symbol: "SOL", direction: "up_first", upper: 64.11, lower: 58.01, stake: 10 };

describe('dbMode "off": market data and quotes keep working', () => {
  it("markets and candles", async () => {
    const m = await read<MarketsResponse>(await marketsGET(), 200);
    expect(m.markets.map((x) => x.symbol)).toEqual(["SOL", "ETH", "BTC"]);
    const c = await read<CandlesResponse>(await candlesGET(get("/markets/SOL/candles?timeframe=1h&limit=10"), params({ symbol: "SOL" })), 200);
    expect(c.candles.length).toBeGreaterThan(0);
  });

  it("POST /api/quote: same numbers as with a database, quote kept in memory for its TTL", async () => {
    const off = await read<QuoteResponse>(await quotePOST(post("/quote", solQuote)), 200);
    expect(off.bettable).toBe(true);
    expect(off.quoteId).toMatch(/^q_/);
    expect((await deps.quotes.get<QuoteResponse>(off.quoteId!))?.payload.outcomes).toEqual(off.outcomes);
    now += 15_000;
    expect(await deps.quotes.get(off.quoteId!)).toBeNull();

    now = FIXTURE_NOW_MS;
    setDepsForTesting({ phoenix: createFixtureReader(), now: () => now, env: readServerEnv({ NODE_ENV: "test" }), quotes: new InMemoryQuoteStore(() => now) });
    const on = await read<QuoteResponse>(await quotePOST(post("/quote", solQuote)), 200);
    const strip = (q: QuoteResponse) => ({ ...q, quoteId: null });
    expect(strip(off)).toEqual(strip(on));
  });
});

describe('dbMode "off": public reads are the empty state', () => {
  it("/api/proof → no bets, zero counts", async () => {
    const p = await read<ProofResponse>(await proofGET(new Request("http://localhost/api/proof")), 200);
    expect(p.bets).toEqual([]);
    expect(p.counts).toMatchObject({ total: 0, distinctSettledWallets: 0, liquidated: 0 });
  });

  it("/api/proof/exists → false", async () => {
    expect(await read<ProofExistsResponse>(await proofExistsGET(new Request("http://localhost/api/proof/exists")), 200)).toEqual({ realBets: false });
  });

  it("/api/feed → no items", async () => {
    const f = await read<FeedResponse>(await feedGET(new Request("http://localhost/api/feed")), 200);
    expect(f.items).toEqual([]);
  });

  it("/api/stats → zeros", async () => {
    const s = await read<StatsResponse>(await statsGET(new Request("http://localhost/api/stats")), 200);
    expect(s).toMatchObject({ realBets: 0, distinctWallets: 0, settled: 0, liquidations: 0, open: 0, notionalVolumeUsd: 0 });
  });

  it("/api/share/[code] → 404 (no shared bets without a database); the /b/[code] loader 404s too", async () => {
    const e = await read<ApiErrorBody>(await shareGET(get("/share/abcdefgh"), params({ code: "abcdefgh" })), 404);
    expect(e.error.code).toBe("NOT_FOUND");
    await expect(loadShare(deps, "abcdefgh")).rejects.toMatchObject({ status: 404 });
  });

  it("POST /api/events → 202, validated and dropped", async () => {
    expect(await read<{ accepted: number }>(await eventsPOST(post("/events", { name: "support_clicked" })), 202)).toEqual({ accepted: 0 });
    await read(await eventsPOST(post("/events", { name: "nope" })), 400);
  });
});

describe('dbMode "off": real-bet routes → 503 REAL_BETS_DISABLED before anything else', () => {
  const id = params({ id: "00000000-0000-4000-8000-000000000000" });
  const us = { "x-vercel-ip-country": "US" };

  it("every real-bet endpoint, even with bad input or from a blocked region", async () => {
    const responses: Response[] = [
      await betsPOST(post("/bets", { quoteId: "q_x", wallet: WALLET })),
      await betsPOST(post("/bets", {}, us)),
      await submitPOST(post("/bets/x/submit", { signature: "x" }), id),
      await closePOST(post("/bets/x/close", { wallet: WALLET }), id),
      await onboardPOST(post("/onboard", { wallet: WALLET })),
      await attestPOST(post("/attest", {})),
      await attestGET(get(`/attest?wallet=${WALLET}`)),
      await meBetsGET(get(`/me/bets?wallet=${WALLET}`)),
      await meBalanceGET(get(`/me/balance?wallet=${WALLET}`)),
    ];
    for (const res of responses) {
      const e = await read<ApiErrorBody>(res, 503);
      expect(e.error.code).toBe("REAL_BETS_DISABLED");
      expect(e.error.message).toMatch(/not enabled/i);
    }
  });
});

describe('dbMode "off": cron', () => {
  it("skips without touching the database, behind CRON_SECRET when it is set", async () => {
    await read(await cronGET(get("/cron/reconcile")), 401);
    await read(await cronGET(get("/cron/reconcile", { authorization: "Bearer wrong" })), 401);
    const ok = await read<{ ok: boolean; skipped: string }>(await cronGET(get("/cron/reconcile", { authorization: `Bearer ${SECRET}` })), 200);
    expect(ok).toMatchObject({ ok: true, skipped: "no database" });
  });

  it("without CRON_SECRET: 200 skipped (nothing to protect)", async () => {
    setupOff({ CRON_SECRET: "" });
    expect(await read<{ ok: boolean; skipped: string }>(await cronGET(get("/cron/reconcile")), 200)).toMatchObject({ ok: true, skipped: "no database" });
  });
});

describe('dbMode "off" never opens a database', () => {
  it("no shared db handle after every route above ran in this file", () => {
    expect((globalThis as { __beforeDb?: unknown }).__beforeDb).toBeUndefined();
  });
});
