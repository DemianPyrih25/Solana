/**
 * Tiny in-process TTL cache with in-flight de-duplication (concurrent misses share one load).
 * Per server instance only; good enough for the MVP's 60 s / 5 s Phoenix caches (PLAN §7.4).
 *
 * Bounded: past `maxEntries` the oldest-written entries go first (expired or not), so a stream of
 * distinct keys can't grow it without limit.
 */
export const DEFAULT_CACHE_MAX_ENTRIES = 500;

export class TtlCache<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();
  private readonly inflight = new Map<string, Promise<V>>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxEntries: number = DEFAULT_CACHE_MAX_ENTRIES,
  ) {}

  async getOrLoad(key: string, ttlMs: number, load: () => Promise<V>): Promise<V> {
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > this.now()) return hit.value;
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const p = load()
      .then((value) => {
        this.entries.delete(key);
        this.entries.set(key, { value, expiresAt: this.now() + ttlMs });
        while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
        return value;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

/** Sets `key` in a plain Map as its newest entry and drops the oldest past `max` (bounded "last good" stores). */
export function setBounded<K, V>(map: Map<K, V>, key: K, value: V, max: number = DEFAULT_CACHE_MAX_ENTRIES): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value!);
}
