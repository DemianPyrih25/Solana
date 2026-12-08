import { describe, expect, it } from "vitest";
import { fixtureFetch, loadFixture, TEST_BUILDER, TEST_PUBKEY, type FakeRoute } from "../test/helpers";
import { createPhoenixClient, DEFAULT_CACHE_TTLS, PHOENIX_API_BASE } from "./client";
import { PhoenixApiError } from "./http";
import { CANDLE_TIMEFRAMES, type ApiCandle } from "./types";
import { fundingPerDay, tokenAmountToNumber, toEpochMs } from "./units";

const routes: FakeRoute[] = [
  { path: "/v1/view/exchange/markets", fixture: "markets.json" },
  { path: "/v1/view/exchange/market/SOL", fixture: "market-SOL.json" },
  { path: "/v1/view/exchange/status", fixture: "exchange-status.json" },
  ...["SOL", "ETH", "BTC"].map((s) => ({ path: `/v1/market/${s}/mark-price`, fixture: `mark-price-${s}.json` })),
  { path: "/v1/market/NOPE/mark-price", fixture: "market-not-found.json", status: 404 },
  { path: "/v1/market/SOL/stats/latest", fixture: "stats-latest-SOL.json" },
  { path: "/v1/market/SOL/stats", fixture: "stats-SOL-1h.json" },
  ...["SOL", "ETH", "BTC"].map((s) => ({ path: `/v1/candles/${s}`, fixture: `candles-${s}-1h.json` })),
  { path: "/v1/view/orderbook/SOL", fixture: "orderbook-SOL.json" },
  { path: "/v1/funding/SOL/rates", fixture: "funding-rates-SOL.json" },
  { path: "/v1/funding/overview", fixture: "funding-overview.json" },
  { path: `/v1/users/${TEST_PUBKEY}/positions`, fixture: "positions-empty.json" },
  { path: `/v1/users/${TEST_BUILDER}/positions`, fixture: "positions-synthetic.json" },
  { path: `/v1/trader/state/${TEST_PUBKEY}`, fixture: "trader-state-cold.json" },
];

function setup(opts: Parameters<typeof createPhoenixClient>[0] = {}) {
  const fake = fixtureFetch(routes);
  let t = 0;
  const clock = { now: () => t, advance: (ms: number) => void (t += ms) };
  const client = createPhoenixClient({ fetch: fake.fetch, now: clock.now, sleep: async () => {}, ...opts });
  return { client, calls: fake.calls, clock };
}

describe("createPhoenixClient (recorded fixtures)", () => {
  it("defaults to the public API base", () => {
    expect(createPhoenixClient().baseUrl).toBe(PHOENIX_API_BASE);
    expect(PHOENIX_API_BASE).toBe("https://perp-api.phoenix.trade");
  });

  it("reads exchange markets with the fields PLAN §4.1 needs", async () => {
    const { client } = setup();
    const markets = await client.getMarkets();
    expect(markets.map((m) => m.symbol).sort()).toEqual(["BTC", "ETH", "SOL"]);
    const sol = markets.find((m) => m.symbol === "SOL");
    expect(sol).toMatchObject({ marketStatus: "active", tickSize: 100, baseLotsDecimals: 2, takerFee: 0.00035 });
    expect(sol?.leverageTiers[0]?.maxLeverage).toBe(25);
    expect(sol?.riskFactors.maintenance).toBe(50);
    expect(typeof sol?.openInterestCapBaseLots).toBe("string"); // JsSafeU64
  });

  it("reads one market and the exchange status", async () => {
    const { client } = setup();
    expect((await client.getMarket("SOL")).symbol).toBe("SOL");
    expect(await client.getExchangeStatus()).toMatchObject({ active: true });
  });

  it("returns the mark price as a number, per symbol", async () => {
    const { client } = setup();
    for (const s of ["SOL", "ETH", "BTC"]) {
      const raw = loadFixture<{ markPrice: { price: number } }>(`mark-price-${s}.json`);
      expect(await client.getMarkPrice(s)).toBe(raw.markPrice.price);
    }
  });

  it("surfaces 404s as PhoenixApiError without retrying", async () => {
    const { client, calls } = setup();
    await expect(client.getMarkPrice("NOPE")).rejects.toBeInstanceOf(PhoenixApiError);
    expect(calls.filter((c) => c.url.pathname.includes("NOPE"))).toHaveLength(1);
  });

  it("reads candles with mark OHLC, oldest first, and passes timeframe/limit", async () => {
    const { client, calls } = setup();
    const candles: ApiCandle[] = await client.getCandles("SOL", { timeframe: "1h", limit: 5 });
    expect(candles).toHaveLength(5);
    for (const c of candles) {
      expect(c).toEqual(
        expect.objectContaining({
          time: expect.any(Number),
          open: expect.any(Number),
          high: expect.any(Number),
          low: expect.any(Number),
          close: expect.any(Number),
          markOpen: expect.any(Number),
          markHigh: expect.any(Number),
          markLow: expect.any(Number),
          markClose: expect.any(Number),
        }),
      );
    }
    const times = candles.map((c) => c.time);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(times[1]! - times[0]!).toBe(3_600_000);
    const url = calls.at(-1)!.url;
    expect(url.pathname).toBe("/v1/candles/SOL");
    expect(Object.fromEntries(url.searchParams)).toEqual({ timeframe: "1h", limit: "5" });
    expect(CANDLE_TIMEFRAMES).toContain("1h");
  });

  it("caches markets for 60 s and candles for 5 s (PLAN §7.4)", async () => {
    const { client, calls, clock } = setup();
    const count = (p: string) => calls.filter((c) => c.url.pathname === p).length;

    await client.getMarkets();
    await client.getMarkets();
    expect(count("/v1/view/exchange/markets")).toBe(1);
    clock.advance(DEFAULT_CACHE_TTLS.markets);
    await client.getMarkets();
    expect(count("/v1/view/exchange/markets")).toBe(2);

    await client.getCandles("SOL", { timeframe: "1h", limit: 5 });
    await client.getCandles("SOL", { timeframe: "1h", limit: 5 });
    await client.getCandles("SOL", { timeframe: "1h", limit: 3 }); // different params → different key
    expect(count("/v1/candles/SOL")).toBe(2);
    clock.advance(5_000);
    await client.getCandles("SOL", { timeframe: "1h", limit: 5 });
    expect(count("/v1/candles/SOL")).toBe(3);
  });

  it("never caches mark price or positions; cache:false disables everything", async () => {
    const { client, calls } = setup();
    await client.getMarkPrice("SOL");
    await client.getMarkPrice("SOL");
    await client.getPositions(TEST_PUBKEY);
    await client.getPositions(TEST_PUBKEY);
    expect(calls).toHaveLength(4);

    const off = setup({ cache: false });
    await off.client.getMarkets();
    await off.client.getMarkets();
    expect(off.calls).toHaveLength(2);
  });

  it("reads orderbook levels as [price, size], best first", async () => {
    const { client } = setup();
    const book = await client.getOrderbook("SOL");
    const [bestBid] = book.bids;
    const [bestAsk] = book.asks;
    expect(bestBid![0]).toBeLessThan(bestAsk![0]);
    expect(book.bids[0]![0]).toBeGreaterThan(book.bids[1]![0]);
    expect(book.mid).toBeCloseTo((bestBid![0] + bestAsk![0]) / 2, 6);
  });

  it("reads funding rates (percent per hour) and converts to φ per day", async () => {
    const { client, calls } = setup();
    const res = await client.getFundingRates("SOL", { limit: 5 });
    expect(res.symbol).toBe("SOL");
    expect(res.rates).toHaveLength(5);
    const last = res.rates.at(-1)!;
    // LIVE: Unix seconds, not ISO.
    expect(toEpochMs(last.timestamp)).toBeGreaterThan(Date.UTC(2026, 0, 1));
    const phi = fundingPerDay(last.fundingRatePercentage, 3600);
    expect(phi).toBeGreaterThan(-0.05);
    expect(phi).toBeLessThan(0.05);
    expect(calls.at(-1)!.url.searchParams.get("limit")).toBe("5");
  });

  it("reads the funding overview series", async () => {
    const { client } = setup();
    const res = await client.getFundingOverview({ perMarketLimit: 2 });
    expect(res.series.map((s) => s.symbol).sort()).toEqual(["BTC", "ETH", "SOL"]);
    expect(res.series[0]!.points[0]).toEqual(
      expect.objectContaining({ fundingRate: expect.any(String), markPrice: expect.any(String) }),
    );
  });

  it("reads latest stats and stats history", async () => {
    const { client, calls } = setup();
    const latest = await client.getLatestStats("SOL");
    expect(latest.mark_price).toBeGreaterThan(0);
    const hist = await client.getStatsHistory("SOL", { timeframe: "1h", limit: 3, startTime: new Date(0) });
    expect(hist.stats.length).toBeGreaterThan(0);
    expect(Object.fromEntries(calls.at(-1)!.url.searchParams)).toEqual({
      timeframe: "1h",
      limit: "3",
      start_time: "1970-01-01T00:00:00.000Z",
    });
  });

  it("reads positions with traderPdaIndex=0 by default (the API requires it)", async () => {
    const { client, calls } = setup();
    const empty = await client.getPositions(TEST_PUBKEY, { limit: 3 });
    expect(empty).toEqual({ data: [], hasMore: false });
    expect(calls.at(-1)!.url.searchParams.get("traderPdaIndex")).toBe("0");

    const page = await client.getPositions(TEST_BUILDER, { marketSymbol: "SOL", status: "closed" });
    expect(Object.fromEntries(calls.at(-1)!.url.searchParams)).toEqual({
      traderPdaIndex: "0",
      marketSymbol: "SOL",
      status: "closed",
    });
    const won = page.data.find((p) => p.closeReason === "takeProfit");
    expect(won).toMatchObject({ status: "closed", side: "long", subaccountIndex: 1 });
    const net = Number(won!.realizedPnl) + Number(won!.fundingPayment) - Number(won!.fees);
    expect(net).toBeCloseTo(Number(won!.netPnl), 6);
  });

  it("getAllPositions follows nextCursor up to maxPages", async () => {
    let n = 0;
    const fetch = async (input: string) => {
      n++;
      const cursor = new URL(input).searchParams.get("cursor");
      const body = cursor
        ? { data: [{ positionId: "b" }], hasMore: false, nextCursor: null }
        : { data: [{ positionId: "a" }], hasMore: true, nextCursor: "c1" };
      return new Response(JSON.stringify(body), { status: 200 });
    };
    const client = createPhoenixClient({ fetch });
    const all = await client.getAllPositions(TEST_PUBKEY);
    expect(all.map((p) => p.positionId)).toEqual(["a", "b"]);
    expect(n).toBe(2);
  });

  it("reads trader state; margin amounts are {value, decimals, ui} objects", async () => {
    const { client, calls } = setup();
    const ts = await client.getTraderState(TEST_PUBKEY);
    expect(calls.at(-1)!.url.searchParams.get("traderPdaIndex")).toBe("0");
    expect(ts.authority).toBe(TEST_PUBKEY);
    const cross = ts.snapshot.subaccounts.find((s) => s.subaccountIndex === 0)!;
    expect(cross.collateral).toBe("0");
    expect(cross.margin?.effectiveCollateral).toEqual({ value: 0, decimals: 6, ui: "0.000000" });
    expect(tokenAmountToNumber(cross.margin!.effectiveCollateral)).toBe(0);
    expect(cross.positions ?? []).toEqual([]); // LIVE: omitted when empty
  });

  it("encodes path segments", async () => {
    const { client, calls } = setup();
    await client.getMarket("SO L/x").catch(() => undefined);
    expect(calls.at(-1)!.url.pathname).toBe("/v1/view/exchange/market/SO%20L%2Fx");
  });

  it("lets a caller stop waiting on a shared cached load", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetch = async () => {
      await gate;
      return new Response("[]", { status: 200 });
    };
    const client = createPhoenixClient({ fetch });
    const controller = new AbortController();
    const aborted = client.getMarkets({ signal: controller.signal });
    const other = client.getMarkets();
    controller.abort(new Error("user left"));
    await expect(aborted).rejects.toThrow("user left");
    release();
    await expect(other).resolves.toEqual([]);
  });
});
