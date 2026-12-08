import { describe, expect, it } from "vitest";
import { TtlCache } from "./cache";

function clock(start = 1_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

describe("TtlCache", () => {
  it("expires entries after their TTL", () => {
    const c = clock();
    const cache = new TtlCache<number>({ now: c.now });
    cache.set("a", 1, 5_000);
    c.advance(4_999);
    expect(cache.get("a")).toBe(1);
    c.advance(1);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it("does not store with ttl <= 0", () => {
    const cache = new TtlCache<number>();
    cache.set("a", 1, 0);
    expect(cache.get("a")).toBeUndefined();
  });

  it("evicts the oldest entry beyond maxEntries", () => {
    const cache = new TtlCache<number>({ maxEntries: 2 });
    cache.set("a", 1, 1_000);
    cache.set("b", 2, 1_000);
    cache.set("c", 3, 1_000);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBe(2);
    expect(cache.get("c")).toBe(3);
  });

  it("getOrLoad de-duplicates concurrent loads and caches the result", async () => {
    const c = clock();
    const cache = new TtlCache<string>({ now: c.now });
    let loads = 0;
    const load = async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 5));
      return `v${loads}`;
    };
    const [x, y] = await Promise.all([cache.getOrLoad("k", 60_000, load), cache.getOrLoad("k", 60_000, load)]);
    expect([x, y, loads]).toEqual(["v1", "v1", 1]);
    expect(await cache.getOrLoad("k", 60_000, load)).toBe("v1");
    c.advance(60_000);
    expect(await cache.getOrLoad("k", 60_000, load)).toBe("v2");
  });

  it("never caches failures", async () => {
    const cache = new TtlCache<number>();
    let n = 0;
    const load = async () => {
      n++;
      if (n === 1) throw new Error("boom");
      return 42;
    };
    await expect(cache.getOrLoad("k", 60_000, load)).rejects.toThrow("boom");
    await expect(cache.getOrLoad("k", 60_000, load)).resolves.toBe(42);
  });
});
