import { describe, expect, it, vi } from "vitest";
import type { Candle } from "@/lib/api/types";
import { createHistoryStore, MAX_OLDER_BARS, mergeCandles, nearLeftEdge, RETRY_MS } from "./history";

const H = 3600;
const c = (time: number, close = 60): Candle => ({ time, open: close, high: close, low: close, close });
/** Hourly candles opening at `from`, `from + 1h`, … (`n` of them). */
const run = (from: number, n: number, close = 60) => Array.from({ length: n }, (_, i) => c(from + i * H, close));

describe("mergeCandles", () => {
  it("puts older pages in front, ascending, one candle per time", () => {
    const merged = mergeCandles(run(0, 3), run(3 * H, 2));
    expect(merged.map((x) => x.time)).toEqual([0, H, 2 * H, 3 * H, 4 * H]);
  });

  it("lets the newer list win on overlapping times and sorts unsorted input", () => {
    const merged = mergeCandles([c(2 * H, 1), c(0, 1), c(H, 1)], [c(2 * H, 9), c(3 * H, 9)]);
    expect(merged.map((x) => [x.time, x.close])).toEqual([
      [0, 1],
      [H, 1],
      [2 * H, 9],
      [3 * H, 9],
    ]);
  });

  it("drops candles without a usable time", () => {
    expect(mergeCandles([c(Number.NaN)], [c(H)])).toHaveLength(1);
  });
});

describe("nearLeftEdge", () => {
  it("is true once the view's left edge is within 20 bars of the first bar", () => {
    expect(nearLeftEdge({ from: 120 })).toBe(false);
    expect(nearLeftEdge({ from: 20.5 })).toBe(false);
    expect(nearLeftEdge({ from: 20 })).toBe(true);
    expect(nearLeftEdge({ from: -3 })).toBe(true);
    expect(nearLeftEdge(null)).toBe(false);
  });
});

describe("createHistoryStore", () => {
  it("prepends pages, then stops when the history runs out", async () => {
    const store = createHistoryStore();
    const pages = [run(100 * H, 50), run(50 * H, 50), []];
    const load = vi.fn(async () => pages.shift() ?? []);
    expect(await store.loadOlder("SOL:1h", 150 * H, load)).toBe(50);
    expect(store.older("SOL:1h")[0]!.time).toBe(100 * H);
    expect(await store.loadOlder("SOL:1h", 100 * H, load)).toBe(50);
    expect(store.older("SOL:1h")).toHaveLength(100);
    expect(store.older("SOL:1h")[0]!.time).toBe(50 * H);
    expect(store.done("SOL:1h")).toBe(false);
    expect(await store.loadOlder("SOL:1h", 50 * H, load)).toBe(0);
    expect(store.done("SOL:1h")).toBe(true);
    // Done: no more requests.
    expect(await store.loadOlder("SOL:1h", 50 * H, load)).toBe(0);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("shares one request between overlapping calls", async () => {
    const store = createHistoryStore();
    let resolve: (rows: Candle[]) => void = () => {};
    const load = vi.fn(() => new Promise<Candle[]>((r) => (resolve = r)));
    const a = store.loadOlder("ETH:1h", 10 * H, load);
    const b = store.loadOlder("ETH:1h", 10 * H, load);
    expect(store.loading("ETH:1h")).toBe(true);
    resolve(run(0, 10));
    expect(await a).toBe(10);
    expect(await b).toBe(10);
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.loading("ETH:1h")).toBe(false);
  });

  it("keeps pages per market and timeframe", async () => {
    const store = createHistoryStore();
    await store.loadOlder("SOL:1h", 10 * H, async () => run(0, 10));
    expect(store.older("SOL:1h")).toHaveLength(10);
    expect(store.older("SOL:4h")).toHaveLength(0);
    expect(store.older("ETH:1h")).toHaveLength(0);
  });

  it("ignores rows at or after `before` and duplicates already loaded", async () => {
    const store = createHistoryStore();
    expect(await store.loadOlder("BTC:1h", 10 * H, async () => run(5 * H, 10))).toBe(5);
    // A page reaching into the loaded bars only adds the ones before them.
    expect(await store.loadOlder("BTC:1h", 5 * H, async () => run(0, 6))).toBe(5);
    expect(store.older("BTC:1h").map((x) => x.time)).toEqual(run(0, 10).map((x) => x.time));
  });

  it("backs off after a failure, then tries again", async () => {
    let t = 1_000_000;
    const store = createHistoryStore(() => t);
    const fail = vi.fn(async () => {
      throw new Error("502");
    });
    expect(await store.loadOlder("SOL:1d", 100 * H, fail)).toBe(0);
    expect(store.done("SOL:1d")).toBe(false);
    expect(await store.loadOlder("SOL:1d", 100 * H, fail)).toBe(0);
    expect(fail).toHaveBeenCalledTimes(1);
    t += RETRY_MS;
    expect(await store.loadOlder("SOL:1d", 100 * H, async () => run(0, 3))).toBe(3);
  });

  it("stops at MAX_OLDER_BARS", async () => {
    const store = createHistoryStore();
    await store.loadOlder("SOL:5m", MAX_OLDER_BARS * H, async () => run(0, MAX_OLDER_BARS));
    expect(store.done("SOL:5m")).toBe(true);
  });
});
