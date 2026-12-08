/**
 * Small in-memory TTL cache with in-flight de-duplication (PLAN §7.4: markets 60 s,
 * candles 5 s). Failed loads are never cached. Per process / per serverless instance:
 * good enough for the MVP; not shared across instances.
 */

export interface TtlCacheOptions {
  /** Oldest entries are evicted past this size. Default 500. */
  maxEntries?: number;
  /** Clock injection for tests. */
  now?: () => number;
}

interface Entry<V> {
  value: V;
  expiresAt: number;
}

export class TtlCache<V = unknown> {
  readonly #entries = new Map<string, Entry<V>>();
  readonly #inflight = new Map<string, Promise<V>>();
  readonly #maxEntries: number;
  readonly #now: () => number;

  constructor(options: TtlCacheOptions = {}) {
    this.#maxEntries = options.maxEntries ?? 500;
    this.#now = options.now ?? Date.now;
  }

  get size(): number {
    return this.#entries.size;
  }

  get(key: string): V | undefined {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.#now()) {
      this.#entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: V, ttlMs: number): void {
    if (ttlMs <= 0) return;
    this.#entries.delete(key); // refresh insertion order
    this.#entries.set(key, { value, expiresAt: this.#now() + ttlMs });
    while (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next().value;
      if (oldest === undefined) break;
      this.#entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.#entries.delete(key);
  }

  clear(): void {
    this.#entries.clear();
  }

  /**
   * Returns the cached value, or runs `load` once even if called concurrently.
   * `ttlMs <= 0` bypasses the cache entirely (but still de-duplicates in-flight loads).
   */
  async getOrLoad(key: string, ttlMs: number, load: () => Promise<V>): Promise<V> {
    if (ttlMs > 0) {
      const hit = this.get(key);
      if (hit !== undefined) return hit;
    }
    const pending = this.#inflight.get(key);
    if (pending) return pending;

    const promise = (async () => {
      try {
        const value = await load();
        this.set(key, value, ttlMs);
        return value;
      } finally {
        this.#inflight.delete(key);
      }
    })();
    this.#inflight.set(key, promise);
    return promise;
  }
}
