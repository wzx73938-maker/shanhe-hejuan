interface CacheEntry {
  promise: Promise<unknown>;
  expiresAt: number;
}

/**
 * Session-only cache for static administrative data. Pending requests share a
 * promise; successful responses live for five minutes from completion. LRU
 * eviction also bounds pending entries, without cancelling another caller's
 * request. An evicted response cannot replace a newer entry for the same URL.
 */
export function createRegionRequestCache(options: {
  maxEntries?: number;
  ttlMs?: number;
  now?: () => number;
} = {}) {
  const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? 128));
  const ttlMs = Math.max(0, options.ttlMs ?? 5 * 60 * 1000);
  const now = options.now ?? Date.now;
  const entries = new Map<string, CacheEntry>();

  return {
    get<T>(url: string, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(url);
      if (hit && hit.expiresAt > now()) {
        entries.delete(url);
        entries.set(url, hit);
        return hit.promise as Promise<T>;
      }
      if (hit) entries.delete(url);

      const entry: CacheEntry = { promise: Promise.resolve(), expiresAt: Infinity };
      entry.promise = Promise.resolve().then(load).then(
        value => {
          if (entries.get(url) === entry) entry.expiresAt = now() + ttlMs;
          return value;
        },
        error => {
          if (entries.get(url) === entry) entries.delete(url);
          throw error;
        },
      );
      entries.set(url, entry);
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest !== undefined) entries.delete(oldest);
      }
      return entry.promise as Promise<T>;
    },
  };
}
