import { afterEach, describe, expect, it } from "vitest";
import { GET as pathGET } from "@/app/api/markets/[symbol]/path/route";
import type { PricePathResponse } from "@/lib/price-path";
import { createFixtureReader } from "./__fixtures__/reader";
import { resetDeps, setDepsForTesting } from "./deps";
import { readServerEnv } from "./env";
import type { PhoenixReader } from "./phoenix/reader";
import type { ApiCandle } from "./phoenix/types";
import { createPricePathService } from "./price-path";

const NOW = 1_796_740_000_000;
const NOW_S = NOW / 1000;

/** A Phoenix reader with one 1m candle per minute up to now; records every candles() call. */
function minuteReader() {
  const calls: { timeframe: string; limit: number; endTime?: number }[] = [];
  const base = createFixtureReader();
  const reader: PhoenixReader = {
    ...base,
    async candles(_symbol, opts) {
      calls.push(opts);
      const frame = { "1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14_400, "1d": 86_400 }[opts.timeframe as "1m"] ?? 60;
      const end = Math.floor(Math.min(opts.endTime ?? NOW, NOW) / 1000 / frame) * frame;
      const out: ApiCandle[] = [];
      for (let i = opts.limit - 1; i >= 0; i--) {
        const t = end - i * frame;
        const p = 60 + Math.sin(t / 600);
        out.push({ time: t * 1000, open: p, high: p + 0.1, low: p - 0.1, close: p, markOpen: p, markHigh: p, markLow: p, markClose: p });
      }
      return out;
    },
  };
  return { reader, calls };
}

describe("price path service", () => {
  it("asks Phoenix once per window, bounded, with the timeframe for the bet's length", async () => {
    const { reader, calls } = minuteReader();
    const svc = createPricePathService(reader, () => NOW);
    const from = NOW_S - 3 * 3600;
    const to = NOW_S - 3600;
    const r = await svc.path("SOL", from, to, 1500);
    expect(r.timeframe).toBe("1m");
    expect(calls).toEqual([{ timeframe: "1m", limit: 121, endTime: Math.floor(to / 60) * 60 * 1000 }]);
    // Closes at their close time, inside the window's candles only, oldest first.
    expect(r.points[0]!.time).toBe(Math.floor(from / 60) * 60 + 60);
    expect(r.points.every((p, i) => i === 0 || p.time > r.points[i - 1]!.time)).toBe(true);
    expect(r.points.length).toBe(121);

    // Cached: a settled window is final.
    await svc.path("SOL", from, to, 64);
    expect(calls).toHaveLength(1);

    const long = await svc.path("SOL", NOW_S - 20 * 86_400, NOW_S - 86_400, 1500);
    expect(long.timeframe).toBe("30m"); // 19 days: 15m would be 1,825 candles
    expect(calls[1]!.limit).toBeLessThanOrEqual(1500);
  });

  it("downsamples on request (thumbnails)", async () => {
    const { reader } = minuteReader();
    const r = await createPricePathService(reader, () => NOW).path("SOL", NOW_S - 6 * 3600, NOW_S - 60, 64);
    expect(r.points.length).toBeLessThanOrEqual(64);
  });

  it("refreshes a window that reaches now after its short TTL", async () => {
    const { reader, calls } = minuteReader();
    let now = NOW;
    const svc = createPricePathService(reader, () => now);
    await svc.path("SOL", NOW_S - 3600, NOW_S, 1500);
    await svc.path("SOL", NOW_S - 3600, NOW_S, 1500);
    expect(calls).toHaveLength(1);
    now += 30_000;
    await svc.path("SOL", NOW_S - 3600, NOW_S, 1500);
    expect(calls).toHaveLength(2);
  });
});

describe("GET /api/markets/:symbol/path", () => {
  afterEach(() => resetDeps());
  const params = (symbol: string) => ({ params: Promise.resolve({ symbol }) });
  const get = (q: string) => new Request(`http://localhost/api/markets/SOL/path?${q}`);
  const setup = () => {
    const m = minuteReader();
    setDepsForTesting({ phoenix: m.reader, now: () => NOW, env: readServerEnv({ NODE_ENV: "test" }) });
    return m;
  };

  it("returns [time, close] pairs for a bet's window, cached by the browser for an hour", async () => {
    setup();
    const res = await pathGET(get(`from=${NOW_S - 7200}&to=${NOW_S - 3600}&max=100`), params("sol"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=3600, s-maxage=21600");
    const body = (await res.json()) as PricePathResponse;
    expect(body).toMatchObject({ symbol: "SOL", timeframe: "1m", frameSec: 60 });
    expect(body.points.length).toBeLessThanOrEqual(100);
    expect(body.points[0]).toHaveLength(2);
  });

  it("serves the price so far with ?last, short-cached", async () => {
    const { calls } = setup();
    const res = await pathGET(get("last=10800&max=360"), params("SOL"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=15, s-maxage=15");
    expect(calls[0]).toMatchObject({ timeframe: "1m", limit: 181 });
  });

  it("rejects a missing or backwards window and unknown markets", async () => {
    setup();
    expect((await pathGET(get(`from=${NOW_S - 60}`), params("SOL"))).status).toBe(400);
    expect((await pathGET(get(`from=${NOW_S - 60}&to=${NOW_S - 120}`), params("SOL"))).status).toBe(400);
    expect((await pathGET(get(`from=${NOW_S - 120}&to=${NOW_S - 60}`), params("NOPE"))).status).toBe(404);
  });
});
