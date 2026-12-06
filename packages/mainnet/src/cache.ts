import { CACHE_TTL_MS } from './constants';

interface Entry<T> {
  expires: number;
  value: Promise<T>;
}

const MAX_ENTRIES = 500;
const store = new Map<string, Entry<unknown>>();

/**
 * In-memory TTL cache. Stores the in-flight promise so concurrent callers
 * share one upstream request; failed promises are evicted immediately.
 * `ttlMs` may be a function of the resolved value (e.g. a short TTL for
 * negative results). Holds at most 500 entries; the oldest is evicted first.
 */
export function cached<T>(
  key: string,
  load: () => Promise<T>,
  ttlMs: number | ((value: T) => number) = CACHE_TTL_MS,
  now = Date.now(),
): Promise<T> {
  const hit = store.get(key) as Entry<T> | undefined;
  if (hit && hit.expires > now) return hit.value;
  store.delete(key); // re-insert so insertion order tracks recency
  const value = load();
  const entry: Entry<T> = { expires: now + (typeof ttlMs === 'number' ? ttlMs : CACHE_TTL_MS), value };
  store.set(key, entry);
  while (store.size > MAX_ENTRIES) store.delete(store.keys().next().value as string);
  value.then(
    (v) => {
      if (typeof ttlMs === 'function') entry.expires = Date.now() + ttlMs(v);
    },
    () => {
      if (store.get(key) === entry) store.delete(key);
    },
  );
  return value;
}

export function clearCache(): void {
  store.clear();
}
