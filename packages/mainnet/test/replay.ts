import { vi } from 'vitest';
import fixtures from './fixtures/recorded.json';
import { requestKey } from './request-key';

type Recorded = { status: number; body: string };
const requests = fixtures.requests as Record<string, Recorded>;

export const recorded = fixtures as unknown as {
  names: Record<string, string>;
  cases: Record<string, { ok?: unknown; error?: string }>;
};

/** Stubs globalThis.fetch with the recorded responses; unknown requests are collected in `misses`. */
export function stubFetchWithFixtures(overrides: Record<string, Recorded> = {}) {
  const misses: string[] = [];
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const key = requestKey(url, typeof init?.body === 'string' ? init.body : undefined);
    calls.push(key);
    const hit = overrides[key] ?? requests[key];
    if (!hit) {
      misses.push(key);
      return new Response('no fixture', { status: 404 });
    }
    return new Response(hit.body, { status: hit.status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return { fn, misses, calls };
}
