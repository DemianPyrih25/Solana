import { describe, expect, it } from "vitest";
import { fixtureFetch, jsonResponse, loadFixture } from "../test/helpers";
import { createHttpClient, type FetchLike } from "./http";
import { compactBody, createPhoenixIxClient, PhoenixIxResponseError } from "./ix-client";
import { buildBracketOpenRequest } from "./orders";

const TRADER = "BdHBxJjFrR8Ra6wQfp3P5VyinXm7u2EcJ1CRwtN38BBA";
const BUILDER = "BeFoRe1111111111111111111111111111111111111";
const noSleep = { sleep: async () => undefined };

describe("http.postJson", () => {
  it("POSTs JSON with content-type and turns safe bigints into numbers", async () => {
    const { fetch, calls } = fixtureFetch([{ path: "/v1/x", body: { ok: true } }]);
    const http = createHttpClient({ baseUrl: "https://perp-api.phoenix.trade", fetch });
    await expect(http.postJson("v1/x", { a: 1n, b: "s" })).resolves.toEqual({ ok: true });
    expect(calls[0]!.init?.method).toBe("POST");
    expect(calls[0]!.init?.headers).toMatchObject({ "content-type": "application/json" });
    expect(calls[0]!.init?.body).toBe('{"a":1,"b":"s"}');
    await expect(http.postJson("v1/x", { a: 2n ** 60n })).rejects.toThrow(RangeError);
  });

  it("retries a 503 by default but never with retry:false", async () => {
    let n = 0;
    const fetch: FetchLike = async () => (++n === 1 ? jsonResponse({ error: "busy" }, 503) : jsonResponse({ ok: 1 }));
    const http = createHttpClient({ baseUrl: "https://x.test", fetch, ...noSleep });
    await expect(http.postJson("a", {})).resolves.toEqual({ ok: 1 });
    n = 0;
    await expect(http.postJson("a", {}, { retry: false })).rejects.toMatchObject({ status: 503 });
    expect(n).toBe(1);
  });
});

describe("createPhoenixIxClient", () => {
  const body = buildBracketOpenRequest({
    authority: TRADER,
    symbol: "BTC",
    direction: "up_first",
    numBaseLots: 27,
    maxPriceInTicks: 46763,
    transferAmount: 10_000_000,
    upper: { triggerPriceInTicks: 48954, executionPriceInTicks: 48709 },
    lower: { triggerPriceInTicks: 44292, executionPriceInTicks: 43294 },
    flightBuilderAuthority: BUILDER,
  });

  it("place-isolated-market-order-enhanced: posts the bracket body, validates the recorded live response", async () => {
    const { fetch, calls } = fixtureFetch([{ path: "/v1/ix/place-isolated-market-order-enhanced", fixture: "live-enhanced-response.json" }]);
    const ix = createPhoenixIxClient({ fetch });
    const res = await ix.placeIsolatedMarketOrderEnhanced(body);
    expect(res.instructions).toHaveLength(8);
    expect(res.estimatedLiquidationPriceUsd).toBeCloseTo(43604.35, 2);
    const sent = JSON.parse(String(calls[0]!.init?.body)) as Record<string, unknown>;
    expect(sent).toMatchObject({ sizePercent: 100, minBaseLotsToFill: 27, transferAmount: 10_000_000 });
  });

  it("maps a Phoenix 400 to PhoenixApiError with the message (recorded refusal)", async () => {
    const { fetch } = fixtureFetch([
      {
        path: "/v1/ix/place-isolated-market-order-enhanced",
        status: 400,
        body: { error: "Cannot place isolated order: Cross margin position already exists for SOL. Close your cross margin position first or set allow_cross_and_isolated_for_asset to true." },
      },
    ]);
    const ix = createPhoenixIxClient({ fetch, ...noSleep });
    await expect(ix.placeIsolatedMarketOrderEnhanced(body)).rejects.toMatchObject({ status: 400, retryable: false, message: expect.stringMatching(/Cross margin position already exists/) });
  });

  it("rejects malformed instruction lists", async () => {
    const bad = loadFixture<{ instructions: { data: number[] }[] }>("live-enhanced-response.json");
    bad.instructions[2]!.data = [300];
    const { fetch } = fixtureFetch([
      { path: "/v1/ix/place-isolated-market-order-enhanced", body: bad },
      { path: "/v1/ix/cancel-conditional-order", body: [] },
      { path: "/v1/ix/place-isolated-market-order", body: [{ programId: "not a key", keys: [], data: [] }] },
    ]);
    const ix = createPhoenixIxClient({ fetch });
    await expect(ix.placeIsolatedMarketOrderEnhanced(body)).rejects.toBeInstanceOf(PhoenixIxResponseError);
    await expect(
      ix.cancelConditionalOrder({ authority: TRADER, traderPdaIndex: 0, symbol: "BTC", conditionalOrderIndex: 0, executionDirection: "less_than" }),
    ).rejects.toThrow(/no instructions/);
    await expect(ix.placeIsolatedMarketOrder(body)).rejects.toThrow(/programId/);
  });

  it("build-register-ixs requires the onboarder; send-register-ixs is never retried", async () => {
    let sends = 0;
    const fetch: FetchLike = async (url) => {
      if (url.endsWith("build-register-ixs")) {
        return jsonResponse({ instructions: [{ programId: "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih", keys: [], data: [1] }], traderPda: TRADER, traderOnboarder: BUILDER, txFeePayer: TRADER, maxPositions: 128, includeRegisterTrader: true });
      }
      sends++;
      return jsonResponse({ error: "busy" }, 503);
    };
    const ix = createPhoenixIxClient({ fetch, ...noSleep });
    await expect(ix.buildRegisterIxs({ traderAuthority: TRADER, txFeePayer: TRADER })).resolves.toMatchObject({ traderOnboarder: BUILDER });
    await expect(ix.sendRegisterIxs({ transaction: "AA==", traderAuthority: TRADER, txFeePayer: TRADER })).rejects.toMatchObject({ status: 503 });
    expect(sends).toBe(1);
  });

  it("compactBody drops null/undefined, keeps zeros and nested objects", () => {
    expect(compactBody({ a: null, b: undefined, c: 0, d: { e: null, f: "x" }, g: [1] })).toEqual({ c: 0, d: { f: "x" }, g: [1] });
  });
});
