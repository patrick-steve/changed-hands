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
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) return (await res.json()) as T;
      lastError = new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      if (res.status !== 429 && res.status < 500) break; // not retryable
      retryAfterMs = res.status === 429 ? Math.min(Number(res.headers.get('retry-after')) * 1000 || 2500, 5000) : 700;
    } catch (e) {
      lastError = e;
    }
    if (attempt === 0) await sleep(retryAfterMs);
  }
  throw new UpstreamError(`Request failed: ${url.replace(/apikey=[^&]+/, "apikey=***")} (${(lastError as Error)?.message ?? lastError})`, lastError);
}
