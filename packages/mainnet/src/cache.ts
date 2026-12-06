import { CACHE_TTL_MS } from './constants';

interface Entry<T> {
  expires: number;
  value: Promise<T>;
}

const store = new Map<string, Entry<unknown>>();

/**
 * In-memory TTL cache. Stores the in-flight promise so concurrent callers
 * share one upstream request; failed promises are evicted immediately.
 */
export function cached<T>(key: string, load: () => Promise<T>, ttlMs = CACHE_TTL_MS, now = Date.now()): Promise<T> {
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && hit.expires > now) return hit.value;
  const value = load();
  store.set(key, { expires: now + ttlMs, value });
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  return value;
}

export function clearCache(): void {
  store.clear();
}
