/**
 * Server contract → view shapes, end to end: real route handlers on the recorded Phoenix
 * fixtures (SOL mark $61.06), then the adapters the UI client uses.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as feedGET } from "@/app/api/feed/route";
import { GET as geoGET } from "@/app/api/geo/route";
import { GET as candlesGET } from "@/app/api/markets/[symbol]/candles/route";
import { GET as marketsGET } from "@/app/api/markets/route";
import { GET as proofGET } from "@/app/api/proof/route";
import { POST as quotePOST } from "@/app/api/quote/route";
import type * as S from "@/lib/api-types";
import { createFixtureReader, FIXTURE_NOW_MS } from "@/server/__fixtures__/reader";
import { resetDeps, setDepsForTesting } from "@/server/deps";
import { readServerEnv } from "@/server/env";
import { adaptCandles, adaptFeed, adaptGeo, adaptMarkets, adaptProof, adaptQuote, toQuoteRequestBody } from "./adapt";

beforeEach(() => {
  setDepsForTesting({ phoenix: createFixtureReader(), now: () => FIXTURE_NOW_MS, env: readServerEnv({ NODE_ENV: "test" }) });
});
afterEach(() => resetDeps());

const BASE = "http://localhost/api";
const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const quote = async (body: S.QuoteRequestBody) =>
  json<S.QuoteResponse>(await quotePOST(new Request(`${BASE}/quote`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })));

describe("adapt", () => {
  it("markets: names, tick, 48 h sparkline ending at the mark, 24 h range", async () => {
    const view = adaptMarkets(await json<S.MarketsResponse>(await marketsGET()));
    const sol = view.markets[0]!;
    expect(view.markets.map((m) => m.name)).toEqual(["Solana", "Ethereum", "Bitcoin"]);
    expect(sol).toMatchObject({ symbol: "SOL", mark: 61.06, tick: 0.01, lot: 0.01, niceStep: 0.1, status: "active" });
    expect(sol.closes).toHaveLength(49);
    expect(sol.closes.at(-1)).toBe(61.06);
    expect(sol.low24h).toBeLessThanOrEqual(61.06);
    expect(sol.high24h).toBeGreaterThanOrEqual(61.06);
    expect(Number.isFinite(sol.change24h)).toBe(true);
  });

  it("candles: keeps OHLC and Unix-second times", async () => {
    const raw = await json<S.CandlesResponse>(await candlesGET(new Request(`${BASE}/markets/SOL/candles?timeframe=1h&limit=5`), { params: Promise.resolve({ symbol: "SOL" }) }));
    const view = adaptCandles(raw, "1h");
    expect(view.candles).toHaveLength(5);
    expect(view.candles[0]).toEqual({ time: raw.candles[0]!.time, open: raw.candles[0]!.open, high: raw.candles[0]!.high, low: raw.candles[0]!.low, close: raw.candles[0]!.close });
  });

  it("quote request: UI direction maps to the server's up_first / down_first", () => {
    expect(toQuoteRequestBody({ symbol: "SOL", direction: "up", upper: 70, lower: 58, stake: 10 })).toEqual({ symbol: "SOL", direction: "up_first", upper: 70, lower: 58, stake: 10 });
    expect(toQuoteRequestBody({ symbol: "SOL", direction: "down", upper: 70, lower: 58, stake: 10, wallet: "w" }).direction).toBe("down_first");
  });

  it("quote: every ticket and drawer figure comes from the server response", async () => {
    const raw = await quote({ symbol: "SOL", direction: "up_first", upper: 64.11, lower: 58.01, stake: 10 });
    const q = adaptQuote(raw);
    const h = raw.underTheHood;
    expect(q).toMatchObject({ symbol: "SOL", direction: "up", upper: 64.11, lower: 58.01, stake: 10, mark: 61.06, tick: 0.01, canary: false });
    expect(q.quoteId).toBe(raw.quoteId);
    expect(q.chance).toBe(raw.chance);
    expect(q.chance).toBeCloseTo((61.06 - 58.01) / (64.11 - 58.01), 4);
    expect(q.outcomes).toMatchObject({
      getBackIfTarget: raw.outcomes.getBackIfTarget,
      getBackIfTargetMin: raw.outcomes.getBackIfTargetAtLeast,
      getBackIfStop: raw.outcomes.getBackIfStop,
      cost: raw.outcomes.feesAndFunding,
      win: h.toWin,
      loss: h.atRisk,
      notional: h.notional,
      leverage: h.leverage,
    });
    expect(q.outcomes.pi).toBeCloseTo(h.centsPerDollar / 100, 6);
    expect(q.outcomes.pi).toBeGreaterThan(0);
    expect(q.outcomes.pi).toBeLessThan(1);
    expect(q.sizing).toMatchObject({ lots: h.lots, size: h.size, liqBound: h.liquidationBound, stopExecution: h.stopExecutionPrice });
    expect(q.timing.within7d).toBeCloseTo(1 - raw.timing.over7Days, 9);
    expect(q.guard.level).toBe("ok");
    expect(q.withdrawFeeUsd).toBe(0.5);
  });

  it("quote: a cost-blocked quote becomes guard level block with its message and no quoteId", async () => {
    const q = adaptQuote(await quote({ symbol: "SOL", direction: "up", upper: 61.67, lower: 60.45, stake: 10 }));
    expect(q.quoteId).toBeNull();
    expect(q.guard.level).toBe("block");
    expect(q.guard.message).toMatch(/\S/);
  });

  it("quote: ETH short keeps its 0.1 tick and the down direction", async () => {
    const q = adaptQuote(await quote({ symbol: "ETH", direction: "down", upper: 1500, lower: 1350, stake: 25 }));
    expect(q).toMatchObject({ direction: "down", tick: 0.1, upper: 1500, lower: 1350 });
  });

  it("proof and feed: empty lists with zero counts until bets exist", async () => {
    const proof = await json<S.ProofResponse>(await proofGET(new Request("http://localhost/api/proof")));
    expect(adaptProof(proof)).toMatchObject({ rows: [], counts: { bets: 0, wallets: 0, settled: 0, liquidations: 0, canary: 0 } });
    const feed = adaptFeed(await json<S.FeedResponse>(await feedGET(new Request("http://localhost/api/feed"))), proof);
    expect(feed.rows).toEqual([]);
    expect(feed.counts.bets).toBe(0);
  });

  it("feed rows keep the privacy bucket and carry no transaction link", () => {
    const empty = { bets: [], counts: { total: 1, open: 1, won: 0, lostStop: 0, cashedOut: 0, liquidated: 0, canary: 0, distinctWallets: 1, distinctSettledWallets: 0 }, updatedAt: "t" };
    const item: S.FeedItem = { code: "B-1", symbol: "SOL", direction: "down_first", upper: 70, lower: 58, chanceAtEntry: 0.3, stakeBucket: "$5–10", wallet: "7xKX…9fQ2", status: "OPEN", isCanary: false, openedAt: "2026-12-06T00:00:00Z" };
    const [row] = adaptFeed({ items: [item], delaySeconds: 60, updatedAt: "t" }, empty).rows;
    expect(row).toMatchObject({ id: "B-1", direction: "down", stakeLabel: "$5–10", openSig: null, closeSig: null, settledAt: null });
  });

  it("geo: drops a null reason", async () => {
    const g = adaptGeo(await json<S.GeoResponse>(await geoGET(new Request(`${BASE}/geo`, { headers: { "x-vercel-ip-country": "US" } }))));
    expect(g).toMatchObject({ country: "US", allowed: false });
    expect(adaptGeo({ country: "DE", region: null, allowed: true, mode: "live", reason: null, source: "vercel", vpn: "unchecked" })).toEqual({ country: "DE", allowed: true });
  });
});
