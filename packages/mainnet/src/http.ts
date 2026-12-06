import { remainingMs, sanitize } from './boundary';
import { REQUEST_TIMEOUT_MS } from './constants';
import { UpstreamError } from './types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * GET JSON with a hard timeout and exactly one retry (network error, timeout,
 * 429 or 5xx). Resolves `fetch` at call time so tests can stub globalThis.fetch.
 */
export async function getJson<T>(url: string): Promise<T> {
  let lastError: unknown;
  let retryAfterMs = 700;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(Math.max(1, Math.min(REQUEST_TIMEOUT_MS, remainingMs()))),
      });
      if (res.ok) return (await res.json()) as T;
      lastError = new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      if (res.status !== 429 && res.status < 500) break; // not retryable
      retryAfterMs = res.status === 429 ? Math.min(Number(res.headers.get('retry-after')) * 1000 || 2500, 5000) : 700;
    } catch (e) {
      lastError = e;
    }
    // Cap the backoff so the retry still fits inside the call's deadline.
    if (attempt === 0) {
      const wait = Math.min(retryAfterMs, remainingMs() - 1_500);
      if (wait <= 0) break;
      await sleep(wait);
    }
  }
  throw new UpstreamError(sanitize(`Request failed: ${url} (${(lastError as Error)?.message ?? lastError})`));
}
