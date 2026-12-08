import { describe, expect, it } from "vitest";
import { createDemoStore, DEMO_STORAGE_KEY, type StorageLike } from "../demo/store";
import { createModeStore, demoParamOn, resolveKind, SESSION_STORAGE_KEY, stripDemoParam } from "./mode";

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

describe("?demo=1", () => {
  it("turns demo on for 1/true/yes/on/empty, not for 0 or absent", () => {
    expect(demoParamOn("?demo=1")).toBe(true);
    expect(demoParamOn("demo=true&x=2")).toBe(true);
    expect(demoParamOn(new URLSearchParams("demo="))).toBe(true);
    expect(demoParamOn("?demo=0")).toBe(false);
    expect(demoParamOn("?x=1")).toBe(false);
  });

  it("strips only the demo param, keeping the path, other params and hash", () => {
    expect(stripDemoParam("http://localhost:3000/m/SOL?u=70&demo=1&l=58#why")).toBe("/m/SOL?u=70&l=58#why");
    expect(stripDemoParam("/markets?demo=1")).toBe("/markets");
    expect(stripDemoParam("/markets?x=1")).toBeNull();
  });
});

describe("session kind", () => {
  it("demo and wallet are exclusive (demo wins while on; the provider ends it when the user connects)", () => {
    expect(resolveKind({ walletConnected: false, demoOn: false })).toBe("none");
    expect(resolveKind({ walletConnected: true, demoOn: false })).toBe("wallet");
    expect(resolveKind({ walletConnected: false, demoOn: true })).toBe("demo");
    expect(resolveKind({ walletConnected: true, demoOn: true })).toBe("demo");
  });

  it("persists the demo flag and notifies subscribers", () => {
    const s = memoryStorage();
    const store = createModeStore(() => s);
    let calls = 0;
    const off = store.subscribe(() => calls++);
    expect(store.demoOn()).toBe(false);
    store.setDemoOn(true);
    expect(s.map.get(SESSION_STORAGE_KEY)).toBe("demo");
    expect(store.demoOn()).toBe(true);
    store.setDemoOn(false);
    expect(store.demoOn()).toBe(false);
    off();
    expect(calls).toBe(2);
  });

  it("falls back to memory when storage throws", () => {
    const store = createModeStore(() => {
      throw new Error("blocked");
    });
    store.setDemoOn(true);
    expect(store.demoOn()).toBe(true);
  });
});

describe("demo store", () => {
  it("creates $100 once, persists updates, resets and survives corrupt data", () => {
    const s = memoryStorage();
    const store = createDemoStore(() => s);
    expect(store.get()).toBeNull();
    const first = store.ensure(1);
    expect(first.balance).toBe(100);
    expect(store.ensure(2)).toBe(first);
    store.update((st) => ({ ...st, balance: 42 }));
    expect(JSON.parse(s.map.get(DEMO_STORAGE_KEY)!).balance).toBe(42);
    expect(createDemoStore(() => s).get()?.balance).toBe(42);
    expect(store.reset(3).balance).toBe(100);
    s.map.set(DEMO_STORAGE_KEY, "{not json");
    expect(store.get()).toBeNull();
    store.clear();
    expect(s.map.has(DEMO_STORAGE_KEY)).toBe(false);
  });

  it("keeps the last marks in memory only", () => {
    const s = memoryStorage();
    const store = createDemoStore(() => s);
    store.setMark("SOL", 62, 1);
    expect(store.marks().get("SOL")?.mark).toBe(62);
    expect([...s.map.keys()]).toEqual([]);
  });
});
