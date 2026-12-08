import { describe, expect, it, vi } from "vitest";
import { jsonResponse } from "../test/helpers";
import { buildUrl, createHttpClient, parseRetryAfter, PhoenixApiError, seg, type FetchLike } from "./http";

const BASE = "https://perp-api.phoenix.trade";

function sequence(...responses: (Response | Error)[]) {
  const calls: string[] = [];
  const fetch: FetchLike = vi.fn(async (input: string) => {
    calls.push(input);
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof Error) throw next;
    return next;
  });
  return { fetch, calls };
}

const noSleep = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
};

describe("buildUrl", () => {
  it("joins base + relative path and drops null/undefined query values", () => {
    expect(buildUrl(BASE, "v1/candles/SOL", { timeframe: "1h", limit: 3, startTime: undefined, x: null })).toBe(
      `${BASE}/v1/candles/SOL?timeframe=1h&limit=3`,
    );
  });

  it("keeps a path prefix on the base URL (e.g. a proxy)", () => {
    expect(buildUrl("http://localhost:3000/api/phx", "v1/view/exchange/status")).toBe(
      "http://localhost:3000/api/phx/v1/view/exchange/status",
    );
  });
});

describe("seg (path segment)", () => {
  it("encodes separators and refuses dot segments that would walk up the Phoenix path", () => {
    expect(seg("a/b?c#d")).toBe("a%2Fb%3Fc%23d");
    expect(seg("SOL")).toBe("SOL");
    for (const bad of ["", ".", ".."]) expect(() => seg(bad)).toThrow(RangeError);
    expect(new URL(`v1/users/${seg("../../admin")}/positions`, "https://perp-api.phoenix.trade/").pathname).toBe("/v1/users/..%2F..%2Fadmin/positions");
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds and HTTP dates", () => {
    expect(parseRetryAfter("2")).toBe(2000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter("soon")).toBeUndefined();
  });
});

describe("createHttpClient.getJson", () => {
  it("returns parsed JSON and sends a GET with accept: application/json", async () => {
    const { fetch } = sequence(jsonResponse({ ok: 1 }));
    const http = createHttpClient({ baseUrl: BASE, fetch });
    await expect(http.getJson("v1/x")).resolves.toEqual({ ok: 1 });
    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    expect(init?.method).toBe("GET");
    expect(init?.headers).toMatchObject({ accept: "application/json" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("retries transient 503s with growing backoff, then succeeds", async () => {
    const { fetch, calls } = sequence(
      jsonResponse({ error: "busy" }, 503),
      jsonResponse({ error: "busy" }, 503),
      jsonResponse({ ok: true }),
    );
    const { waits, sleep } = noSleep();
    const http = createHttpClient({ baseUrl: BASE, fetch, sleep, random: () => 1, backoffMs: 100, retries: 2 });
    await expect(http.getJson("v1/x")).resolves.toEqual({ ok: true });
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([100, 200]);
  });

  it("honours Retry-After on 429 (capped by maxBackoffMs)", async () => {
    const { fetch } = sequence(
      jsonResponse({ error: "slow down" }, 429, { "retry-after": "3" }),
      jsonResponse({ error: "slow down" }, 429, { "retry-after": "60" }),
      jsonResponse([1, 2]),
    );
    const { waits, sleep } = noSleep();
    const http = createHttpClient({ baseUrl: BASE, fetch, sleep, maxBackoffMs: 5000 });
    await expect(http.getJson("v1/x")).resolves.toEqual([1, 2]);
    expect(waits).toEqual([3000, 5000]);
  });

  it("fails fast on 404 with a typed error carrying the body", async () => {
    const { fetch, calls } = sequence(jsonResponse({ error: "Market 'NOPE' not found" }, 404));
    const http = createHttpClient({ baseUrl: BASE, fetch, sleep: async () => {} });
    const err = await http.getJson("v1/market/NOPE/mark-price").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PhoenixApiError);
    expect(err).toMatchObject({ status: 404, retryable: false, body: { error: "Market 'NOPE' not found" } });
    expect((err as Error).message).toContain("Market 'NOPE' not found");
    expect(calls).toHaveLength(1);
  });

  it("keeps plain-text error bodies (the API sends some 400s as text)", async () => {
    const { fetch } = sequence(
      new Response("Failed to deserialize query string: missing field `traderPdaIndex`", { status: 400 }),
    );
    const http = createHttpClient({ baseUrl: BASE, fetch });
    await expect(http.getJson("v1/users/x/positions")).rejects.toMatchObject({
      status: 400,
      body: expect.stringContaining("traderPdaIndex"),
    });
  });

  it("gives up after `retries` and reports the last error", async () => {
    const { fetch, calls } = sequence(new TypeError("fetch failed"), new TypeError("fetch failed"));
    const http = createHttpClient({ baseUrl: BASE, fetch, retries: 1, sleep: async () => {} });
    await expect(http.getJson("v1/x")).rejects.toMatchObject({ status: undefined, retryable: true });
    expect(calls).toHaveLength(2);
  });

  it("times out a hung request and retries it", async () => {
    let n = 0;
    const fetch: FetchLike = (_input, init) => {
      n++;
      if (n === 1) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        });
      }
      return Promise.resolve(jsonResponse({ ok: "second" }));
    };
    const http = createHttpClient({ baseUrl: BASE, fetch, timeoutMs: 20, sleep: async () => {} });
    await expect(http.getJson("v1/x")).resolves.toEqual({ ok: "second" });
    expect(n).toBe(2);
  });

  it("does not retry when the caller aborts", async () => {
    const controller = new AbortController();
    let n = 0;
    const fetch: FetchLike = (_input, init) => {
      n++;
      controller.abort();
      return Promise.reject(init?.signal?.reason ?? new Error("aborted"));
    };
    const http = createHttpClient({ baseUrl: BASE, fetch, sleep: async () => {} });
    await expect(http.getJson("v1/x", { signal: controller.signal })).rejects.toMatchObject({ retryable: false });
    expect(n).toBe(1);
  });

  it("rejects a 200 that is not JSON", async () => {
    const { fetch } = sequence(new Response("<html>", { status: 200 }));
    const http = createHttpClient({ baseUrl: BASE, fetch });
    await expect(http.getJson("v1/x")).rejects.toMatchObject({ status: 200, retryable: false });
  });
});
