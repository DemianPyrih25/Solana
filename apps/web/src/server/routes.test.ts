/**
 * Route handlers called directly (no server), backed by Phoenix fixtures captured 2026-12-06.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as attestPOST } from "@/app/api/attest/route";
import { POST as closePOST } from "@/app/api/bets/[id]/close/route";
import { POST as submitPOST } from "@/app/api/bets/[id]/submit/route";
import { POST as betsPOST } from "@/app/api/bets/route";
import { GET as cronGET } from "@/app/api/cron/reconcile/route";
import { GET as feedGET } from "@/app/api/feed/route";
import { GET as geoGET } from "@/app/api/geo/route";
import { GET as candlesGET } from "@/app/api/markets/[symbol]/candles/route";
import { GET as marketsGET } from "@/app/api/markets/route";
import { GET as meBetsGET } from "@/app/api/me/bets/route";
import { POST as onboardPOST } from "@/app/api/onboard/route";
import { GET as proofGET } from "@/app/api/proof/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import type {
  ApiErrorBody,
  CandlesResponse,
  FeedResponse,
  GeoResponse,
  MarketsResponse,
  ProofResponse,
  QuoteResponse,
} from "@/lib/api-types";
import { createFixtureReader, FIXTURE_NOW_MS, type FixtureOptions } from "./__fixtures__/reader";
import { resetDeps, setDepsForTesting, type ServerDeps } from "./deps";
import { readServerEnv } from "./env";
import { RateLimiter } from "./rate-limit";

const CANARY = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const OTHER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const BASE = "http://localhost/api";

let now = FIXTURE_NOW_MS;
let deps: ServerDeps;

function setup(fx: FixtureOptions = {}, env: Record<string, string> = {}, limiter?: RateLimiter, actionLimiter?: RateLimiter) {
  deps = setDepsForTesting({
    phoenix: createFixtureReader(fx),
    now: () => now,
    env: readServerEnv({ NODE_ENV: "test", NEXT_PUBLIC_REAL_BETS: "1", CANARY_WALLETS: `${CANARY}, other`, CRON_SECRET: "s3cret", ...env }),
    ...(limiter ? { quoteLimiter: limiter } : {}),
    ...(actionLimiter ? { actionLimiter } : {}),
  });
}

beforeEach(() => {
  now = FIXTURE_NOW_MS;
  setup();
});
afterEach(() => resetDeps());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${BASE}${path}`, { headers });
const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function read<T>(res: Response, status: number): Promise<T> {
  const body = (await res.json()) as T;
  expect(res.status, JSON.stringify(body)).toBe(status);
  return body;
}

// Live SOL mark in the fixture: $61.06.
const solQuote = (o: Record<string, unknown> = {}) => ({ symbol: "SOL", direction: "up_first", upper: 64.11, lower: 58.01, stake: 10, ...o });

describe("GET /api/markets", () => {
  it("returns SOL, ETH, BTC with params, σ and funding", async () => {
    const body = await read<MarketsResponse>(await marketsGET(), 200);
    expect(body.markets.map((m) => m.symbol)).toEqual(["SOL", "ETH", "BTC"]);
    const sol = body.markets[0]!;
    expect(sol).toMatchObject({ mark: 61.06, tickUsd: 0.01, lot: 0.01, maxLeverage: 25, maintenance: 0.02, tradable: true, niceStepUsd: 0.1 });
    expect(sol.fees.perSide).toBeCloseTo(0.00085, 12);
    expect(sol.sigmaDay).toBeCloseTo(0.0463, 3);
    expect(sol.funding.perDay).toBeCloseTo(0.0003168, 7);
    expect(sol.funding.stressPerDay).toBe(0.001);
    expect(sol.sparkline).toHaveLength(49);
    expect(sol.sparkline.at(-1)).toBe(61.06);
    expect(sol.low24h).not.toBeNull();
    expect(sol.low24h!).toBeLessThanOrEqual(61.06);
    expect(sol.high24h!).toBeGreaterThanOrEqual(61.06);
    expect(sol.change24h).not.toBeNull();
    expect(body.markets[2]).toMatchObject({ symbol: "BTC", tickUsd: 1, lot: 0.0001, maxLeverage: 40, maintenance: 0.0125 });
    expect(body.exchange).toMatchObject({ active: true, gated: true });
  });

  it("maps a Phoenix outage to 502 UPSTREAM_UNAVAILABLE", async () => {
    setup({ failing: true });
    const body = await read<ApiErrorBody>(await marketsGET(), 502);
    expect(body.error.code).toBe("UPSTREAM_UNAVAILABLE");
  });
});

describe("GET /api/markets/:symbol/candles", () => {
  it("returns ascending mark candles with Unix-second times", async () => {
    const res = await candlesGET(get("/markets/sol/candles?timeframe=1h&limit=50"), params({ symbol: "sol" }));
    const body = await read<CandlesResponse>(res, 200);
    expect(body).toMatchObject({ symbol: "SOL", timeframe: "1h" });
    expect(body.candles).toHaveLength(50);
    const [a, b] = body.candles;
    expect(b!.time - a!.time).toBe(3600);
    expect(a!.time).toBeLessThan(1e11);
    expect(res.headers.get("cache-control")).toBe("public, max-age=5, s-maxage=5");
  });

  it("pages back with before=<unix s>: older candles only, then an empty list", async () => {
    const latest = await read<CandlesResponse>(await candlesGET(get("/markets/SOL/candles?timeframe=1h&limit=20"), params({ symbol: "SOL" })), 200);
    const first = latest.candles[0]!.time;
    const res = await candlesGET(get(`/markets/SOL/candles?timeframe=1h&limit=30&before=${first}`), params({ symbol: "SOL" }));
    const page = await read<CandlesResponse>(res, 200);
    expect(page.candles).toHaveLength(30);
    expect(page.candles.at(-1)!.time).toBe(first - 3600);
    expect(page.candles.every((c) => c.time < first)).toBe(true);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=3600");
    const none = await read<CandlesResponse>(await candlesGET(get("/markets/SOL/candles?timeframe=1h&before=1000"), params({ symbol: "SOL" })), 200);
    expect(none.candles).toEqual([]);
    await read(await candlesGET(get("/markets/SOL/candles?before=abc"), params({ symbol: "SOL" })), 400);
  });

  it("validates timeframe and symbol", async () => {
    const bad = await read<ApiErrorBody>(await candlesGET(get("/markets/SOL/candles?timeframe=7m"), params({ symbol: "SOL" })), 400);
    expect(bad.error.code).toBe("INVALID_INPUT");
    await read(await candlesGET(get("/markets/SOL/candles?limit=0"), params({ symbol: "SOL" })), 400);
    const nf = await read<ApiErrorBody>(await candlesGET(get("/markets/DOGE/candles"), params({ symbol: "DOGE" })), 404);
    expect(nf.error.code).toBe("NOT_FOUND");
  });
});

describe("POST /api/quote", () => {
  it("quotes a ±5 % coin flip on live fixture data and stores it for 15 s", async () => {
    const q = await read<QuoteResponse>(await quotePOST(post("/quote", solQuote())), 200);
    expect(q.bettable).toBe(true);
    expect(q.quoteId).toMatch(/^q_/);
    expect(q.expiresAt).toBe(new Date(FIXTURE_NOW_MS + 15_000).toISOString());
    expect(q).toMatchObject({ symbol: "SOL", direction: "up_first", mark: 61.06, canary: false, ttlMs: 15_000 });
    expect(q.chance).toBeCloseTo(0.5, 2);
    expect(q.outcomes.getBackIfTarget).toBeGreaterThan(10);
    expect(q.outcomes.getBackIfStop).toBeGreaterThan(0);
    expect(q.outcomes.getBackIfStop).toBeLessThan(10);
    expect(q.outcomes.feesAndFunding).toBeGreaterThan(0);
    expect(q.underTheHood.liquidationAfterStress).toBeLessThanOrEqual(q.underTheHood.liquidationBound);
    expect(q.underTheHood.lots).toBeGreaterThanOrEqual(20);
    expect(q.guards.status).toBe("ok");
    expect(q.costs.withdrawFeeUsd).toBe(0.5);

    const stored = await deps.quotes.get<QuoteResponse>(q.quoteId!);
    expect(stored?.payload.outcomes).toEqual(q.outcomes);
    now += 15_000;
    expect(await deps.quotes.get(q.quoteId!)).toBeNull();
  });

  it("recomputes at the current mark (server never trusts client numbers)", async () => {
    setup({ marks: { SOL: 60 } });
    const q = await read<QuoteResponse>(await quotePOST(post("/quote", solQuote())), 200);
    expect(q.mark).toBe(60);
    expect(q.chance).toBeCloseTo((60 - 58.01) / (64.11 - 58.01), 5);
  });

  it("blocked quotes carry numbers and guard issues but no quoteId", async () => {
    const q = await read<QuoteResponse>(await quotePOST(post("/quote", solQuote({ upper: 61.67, lower: 60.45 }))), 200);
    expect(q.bettable).toBe(false);
    expect(q.quoteId).toBeNull();
    expect(q.guards.issues.map((i) => i.code)).toContain("COST_BLOCK");
  });

  it("canary allow-list (CANARY_WALLETS) lifts the cost block for that wallet only", async () => {
    const tight = solQuote({ upper: 61.67, lower: 60.45 });
    const c = await read<QuoteResponse>(await quotePOST(post("/quote", { ...tight, wallet: CANARY })), 200);
    expect(c).toMatchObject({ canary: true, bettable: true });
    expect(c.quoteId).not.toBeNull();
    expect((await deps.quotes.get(c.quoteId!))?.canary).toBe(true);
    const o = await read<QuoteResponse>(await quotePOST(post("/quote", { ...tight, wallet: OTHER })), 200);
    expect(o).toMatchObject({ canary: false, bettable: false, quoteId: null });
  });

  it("'at least' is priced at the TP execution limit the order actually sends (off-grid U·0.995)", async () => {
    // 64.11·0.995 = 63.78945 → TP limit 6378 ticks = $63.78.
    const q = await read<QuoteResponse>(await quotePOST(post("/quote", solQuote())), 200);
    const h = q.underTheHood;
    expect(h.order.greaterTrigger.executionPriceInTicks).toBe(6378);
    const tp = h.order.greaterTrigger.executionPriceInTicks * 0.01;
    const f = h.fees.open / (h.size * q.mark);
    const atLeast = q.stake.usd + h.size * (tp - q.mark) - h.fees.open - f * h.size * tp - h.estFunding.ifTarget;
    expect(Math.abs(q.outcomes.getBackIfTargetAtLeast - atLeast)).toBeLessThan(0.001);
  });

  it("works for ETH and BTC with their own tick/lot", async () => {
    const eth = await read<QuoteResponse>(await quotePOST(post("/quote", { symbol: "ETH", direction: "down", upper: 1500, lower: 1350, stake: 25 })), 200);
    expect(eth.levels.upper.ticks).toBe(15_000);
    expect(eth.underTheHood.side).toBe("short");
    const btc = await read<QuoteResponse>(await quotePOST(post("/quote", { symbol: "BTC", direction: "up", upper: 48_100.4, lower: 43_600, stake: 50 })), 200);
    expect(btc.levels.upper).toMatchObject({ price: 48_100, ticks: 48_100 });
    expect(btc.bettable).toBe(true);
  });

  it("rejects bad input: 400 for schema/JSON, 422 for crossed levels, 404 for unknown market", async () => {
    const e1 = await read<ApiErrorBody>(await quotePOST(post("/quote", { symbol: "SOL" })), 400);
    expect(e1.error.code).toBe("INVALID_INPUT");
    expect(Array.isArray(e1.error.details)).toBe(true);
    const e2 = await read<ApiErrorBody>(await quotePOST(post("/quote", "{nope")), 400);
    expect(e2.error.code).toBe("BAD_REQUEST");
    const e3 = await read<ApiErrorBody>(await quotePOST(post("/quote", solQuote({ upper: 60, lower: 58 }))), 422);
    expect(e3.error.code).toBe("LEVELS_CROSSED");
    await read(await quotePOST(post("/quote", solQuote({ symbol: "TSLA" }))), 404);
  });

  it("paused market → MARKET_HALTED block", async () => {
    setup({ patchMarket: (m) => (m.symbol === "SOL" ? { ...m, marketStatus: "paused" } : m) });
    const q = await read<QuoteResponse>(await quotePOST(post("/quote", solQuote())), 200);
    expect(q.bettable).toBe(false);
    expect(q.guards.issues[0]?.code).toBe("MARKET_HALTED");
  });

  it.each([
    ["lower snaps to 0", { lower: 0.001 }],
    ["upper beyond safe ticks", { upper: 1e308 }],
    ["stake rounds to $0", { stake: 0.001 }],
  ])("rejects degenerate input (%s) with 400, not 500", async (_, o) => {
    const e = await read<ApiErrorBody>(await quotePOST(post("/quote", solQuote(o))), 400);
    expect(e.error.code).toBe("INVALID_INPUT");
  });

  it("rate-limits per IP", async () => {
    setup({}, {}, new RateLimiter(2, 60_000, () => now));
    const h = { "x-forwarded-for": "1.2.3.4" };
    await read(await quotePOST(post("/quote", solQuote(), h)), 200);
    await read(await quotePOST(post("/quote", solQuote(), h)), 200);
    const e = await read<ApiErrorBody>(await quotePOST(post("/quote", solQuote(), h)), 429);
    expect(e.error.code).toBe("RATE_LIMITED");
    await read(await quotePOST(post("/quote", solQuote(), { "x-forwarded-for": "5.6.7.8" })), 200);
  });
});

describe("GET /api/geo", () => {
  it("reads Vercel / Cloudflare headers; dev default allowed", async () => {
    expect(await read<GeoResponse>(await geoGET(get("/geo", { "x-vercel-ip-country": "US" })), 200)).toMatchObject({
      country: "US",
      allowed: false,
      mode: "simulation",
    });
    expect(await read<GeoResponse>(await geoGET(get("/geo", { "cf-ipcountry": "SG" })), 200)).toMatchObject({ allowed: true });
    expect(await read<GeoResponse>(await geoGET(get("/geo")), 200)).toMatchObject({ country: null, allowed: true });
  });

  it("production without headers is not allowed", async () => {
    setup({}, { NODE_ENV: "production" });
    expect(await read<GeoResponse>(await geoGET(get("/geo")), 200)).toMatchObject({ allowed: false });
  });
});

describe("GET /api/feed and /api/proof (empty, final shape)", () => {
  it("feed", async () => {
    const f = await read<FeedResponse>(await feedGET(new Request("http://localhost/api/feed")), 200);
    expect(f).toEqual({ items: [], delaySeconds: 10, updatedAt: new Date(FIXTURE_NOW_MS).toISOString() });
  });
  it("proof", async () => {
    const p = await read<ProofResponse>(await proofGET(new Request("http://localhost/api/proof")), 200);
    expect(p.bets).toEqual([]);
    expect(p.counts).toMatchObject({ total: 0, distinctSettledWallets: 0, liquidated: 0 });
  });
});

describe("bet lifecycle routes: gates (full flows in bets/lifecycle.test.ts)", () => {
  const de = { "x-vercel-ip-country": "DE" };
  const ctx = { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000000" }) };

  it("POST /api/bets without FLIGHT_BUILDER_AUTHORITY → 503 NOT_CONFIGURED (clear error, no fake tx)", async () => {
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", { quoteId: "q_x", wallet: OTHER }, de)), 503);
    expect(e.error.code).toBe("NOT_CONFIGURED");
    expect(e.error.message).toContain("FLIGHT_BUILDER_AUTHORITY");
  });

  it("invalid bodies are 400 INVALID_INPUT", async () => {
    await read(await betsPOST(post("/bets", {}, de)), 400);
    await read(await submitPOST(post("/bets/x/submit", {}, de), ctx), 400);
    await read(await closePOST(post("/bets/x/close", {}, de), ctx), 400);
    await read(await onboardPOST(post("/onboard", {}, de)), 400);
    await read(await attestPOST(post("/attest", {}, de)), 400);
    await read(await meBetsGET(get("/me/bets?wallet=nope")), 400);
  });

  it("build/submit routes enforce geo first (403 from the US)", async () => {
    const us = { "x-vercel-ip-country": "US" };
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", {}, us)), 403);
    expect(e.error.code).toBe("FORBIDDEN_REGION");
    await read(await submitPOST(post("/bets/x/submit", {}, us), ctx), 403);
    await read(await closePOST(post("/bets/x/close", {}, us), ctx), 403);
    await read(await onboardPOST(post("/onboard", {}, us)), 403);
    await read(await attestPOST(post("/attest", {}, us)), 403);
  });

  it("build/submit routes are rate-limited per IP and route (PLAN §7.8)", async () => {
    setup({}, {}, undefined, new RateLimiter(1, 60_000, () => now));
    const h = { ...de, "x-forwarded-for": "1.2.3.4" };
    await read(await betsPOST(post("/bets", {}, h)), 400);
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", {}, h)), 429);
    expect(e.error.code).toBe("RATE_LIMITED");
    await read(await onboardPOST(post("/onboard", {}, h)), 400);
    await read(await onboardPOST(post("/onboard", {}, h)), 429);
    await read(await submitPOST(post("/bets/x/submit", {}, h), ctx), 400);
    await read(await submitPOST(post("/bets/x/submit", {}, h), ctx), 429);
    await read(await betsPOST(post("/bets", {}, { ...de, "x-forwarded-for": "5.6.7.8" })), 400);
  });

  it("GEO_OVERRIDE_COUNTRY is ignored in production", async () => {
    setup({}, { NODE_ENV: "production", GEO_OVERRIDE_COUNTRY: "DE" });
    await read(await betsPOST(post("/bets", {}, { "x-vercel-ip-country": "US" })), 403);
    expect(await read<GeoResponse>(await geoGET(get("/geo", { "x-vercel-ip-country": "US" })), 200)).toMatchObject({ allowed: false, source: "vercel" });
  });

  it("a malformed geo header counts as unknown (blocked in production), not a 500", async () => {
    setup({}, { NODE_ENV: "production" });
    const e = await read<ApiErrorBody>(await betsPOST(post("/bets", {}, { "x-vercel-ip-country": "%E0%A4%A" })), 403);
    expect(e.error.code).toBe("FORBIDDEN_REGION");
  });

  it("cron is secret-checked before anything else", async () => {
    await read(await cronGET(get("/cron/reconcile")), 401);
    await read(await cronGET(get("/cron/reconcile", { authorization: "Bearer wrong" })), 401);
    expect(await read<{ ok: boolean; wallets: number }>(await cronGET(get("/cron/reconcile", { authorization: "Bearer s3cret" })), 200)).toMatchObject({
      ok: true,
      wallets: 0,
    });
    await read(await cronGET(get("/cron/reconcile", { "x-cron-secret": "s3cret" })), 200);
    setup({}, { CRON_SECRET: "" });
    const e = await read<ApiErrorBody>(await cronGET(get("/cron/reconcile", { authorization: "Bearer s3cret" })), 503);
    expect(e.error.code).toBe("NOT_CONFIGURED");
  });
});
