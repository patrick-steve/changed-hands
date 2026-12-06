import { AsyncLocalStorage } from 'node:async_hooks';
import { MainnetError, UpstreamError } from './types';

/** Overall budget for one public call (verdict or panel). */
export const DEADLINE_MS = 8_000;

const store = new AsyncLocalStorage<{ deadline: number }>();

/** Milliseconds left in the current call's budget (Infinity outside a call). */
export function remainingMs(): number {
  const s = store.getStore();
  return s ? s.deadline - Date.now() : Infinity;
}

/** Strip API keys and anything that came from env (RPC URLs may embed a key). */
export function sanitize(message: string): string {
  let out = message.replace(/apikey=[^&\s"')]+/gi, 'apikey=***');
  for (const secret of [process.env.MAINNET_RPC_URL, process.env.BLOCKSCOUT_API_KEY]) {
    if (!secret) continue;
    out = out.split(secret).join('[redacted]');
    try {
      const u = new URL(secret);
      for (const part of [u.href, u.href.replace(/\/$/, ''), u.pathname.length > 1 ? u.pathname : '', u.search.length > 1 ? u.search : '']) {
        if (part) out = out.split(part).join('[redacted]');
      }
    } catch {
      /* not a URL: the plain replace above is enough */
    }
  }
  return out;
}

/**
 * Package boundary: runs `fn` under an overall deadline and guarantees that
 * only MainnetError subclasses escape, with secrets removed from messages.
 */
export async function guarded<T>(fn: () => Promise<T>, ms = DEADLINE_MS): Promise<T> {
  if (store.getStore()) return fn(); // nested call: the outer deadline and sanitising apply
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new UpstreamError('timeout')), ms);
  });
  try {
    return await Promise.race([store.run({ deadline: Date.now() + ms }, fn), timeout]);
  } catch (e) {
    if (e instanceof MainnetError) {
      if (e instanceof UpstreamError) throw new UpstreamError(sanitize(e.message));
      throw e;
    }
    throw new UpstreamError(sanitize((e as Error)?.message ?? String(e)));
  } finally {
    clearTimeout(timer);
  }
}
