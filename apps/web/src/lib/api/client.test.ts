import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiClientError, mockModeFrom } from "./client";

afterEach(() => vi.unstubAllGlobals());

const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("mockModeFrom", () => {
  it("parses NEXT_PUBLIC_USE_MOCKS", () => {
    expect(mockModeFrom("1")).toBe("always");
    expect(mockModeFrom("true")).toBe("always");
    expect(mockModeFrom(" Fallback ")).toBe("fallback");
    expect(mockModeFrom("0")).toBe("off");
    expect(mockModeFrom(undefined)).toBe("off");
  });
});

describe("api client", () => {
  it("always: serves mocks without touching the network", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await api.markets({ mode: "always" });
    expect(r.source).toBe("mock");
    expect(r.data.markets.map((m) => m.symbol)).toEqual(["SOL", "ETH", "BTC"]);
    expect(f).not.toHaveBeenCalled();
  });

  it("fallback: uses the API when it answers", async () => {
    vi.stubGlobal("fetch", reply(200, { markets: [], exchange: { active: true, gated: false, runningState: null, withdrawalsAvailable: null }, updatedAt: "x" }));
    const r = await api.markets({ mode: "fallback" });
    expect(r).toEqual({ data: { markets: [], asOf: "x" }, source: "api" });
  });

  it("fallback: serves mocks when the route is missing or unreachable", async () => {
    vi.stubGlobal("fetch", reply(404, { error: { code: "NOT_FOUND", message: "nope" } }));
    expect((await api.proof({ mode: "fallback" })).source).toBe("mock");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect((await api.proof({ mode: "fallback" })).source).toBe("mock");
  });

  it("fallback: real API errors are not masked by mocks", async () => {
    vi.stubGlobal("fetch", reply(422, { error: { code: "LEVELS_TOO_CLOSE", message: "Too close" } }));
    await expect(api.quote({ symbol: "SOL", direction: "up", upper: 62.5, lower: 61.5, stake: 10 }, { mode: "fallback" })).rejects.toMatchObject({
      status: 422,
      code: "LEVELS_TOO_CLOSE",
    });
  });

  it("off: errors carry status and code", async () => {
    vi.stubGlobal("fetch", reply(503, { error: { code: "STALE_PRICE", message: "Prices are stale" } }));
    const err = await api.markets({ mode: "off" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect(err).toMatchObject({ status: 503, code: "STALE_PRICE", message: "Prices are stale" });
  });

  it("mock quotes: crossed levels are an API-shaped error; far levels are blocked by the guard", async () => {
    await expect(api.quote({ symbol: "SOL", direction: "up", upper: 1, lower: 0.5, stake: 10 }, { mode: "always" })).rejects.toMatchObject({
      status: 422,
      code: "LEVELS_CROSSED",
    });
    const far = await api.quote({ symbol: "SOL", direction: "up", upper: 200, lower: 58, stake: 10 }, { mode: "always" });
    expect(far.data.guard.level).toBe("block");
  });
});
