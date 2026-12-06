/**
 * In-memory rate limits for the live demo's write routes: every session,
 * take, pay, agent, override and revoke spends Sepolia gas from the demo
 * wallets, so one visitor (or a script) must not drain them.
 *
 * Token buckets per (route, client IP) and per route globally, refilled
 * continuously over a minute. Per server instance only: a soft guard for a
 * hackathon demo, not a security boundary. Over the limit: 429 `{ error }`.
 */
import { isMockEnabled } from './backend';
import { DemoError } from './errors';

export type LimitedRoute = 'session' | 'take' | 'pay' | 'agent' | 'override' | 'revoke';

/** Requests per minute: [per IP, global]. */
export const LIMITS: Record<LimitedRoute, [perIp: number, global: number]> = {
  session: [5, 30],
  take: [10, 30],
  pay: [20, 120],
  agent: [20, 120],
  override: [10, 60],
  revoke: [5, 30],
};

const WINDOW_MS = 60_000;
const MAX_BUCKETS = 10_000;

interface Bucket {
  tokens: number;
  at: number;
}

export function createLimiter(limits = LIMITS, now: () => number = Date.now) {
  const buckets = new Map<string, Bucket>();

  /** Refill, then take one token; false when the bucket is empty. */
  function take(key: string, capacity: number, t: number): boolean {
    const b = buckets.get(key) ?? { tokens: capacity, at: t };
    b.tokens = Math.min(capacity, b.tokens + ((t - b.at) * capacity) / WINDOW_MS);
    b.at = t;
    buckets.set(key, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  return function check(route: LimitedRoute, ip: string): void {
    const t = now();
    if (buckets.size > MAX_BUCKETS) buckets.clear();
    const [perIp, global] = limits[route];
    // Per IP first, so one noisy client cannot spend the global budget.
    if (!take(`${route}:${ip}`, perIp, t) || !take(`${route}:*`, global, t)) {
      throw new DemoError(429, 'Too many requests. Please wait a minute and try again.');
    }
  };
}

/** The client IP as the platform reports it (Vercel sets x-forwarded-for). */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || req.headers.get('x-real-ip')?.trim() || 'unknown';
}

const slot = globalThis as typeof globalThis & { __soterRateLimiter?: ReturnType<typeof createLimiter> };

/** Throws 429 when `req` is over the limit for `route`. Only the live backend is limited. */
export function rateLimit(req: Request, route: LimitedRoute): void {
  if (isMockEnabled()) return;
  slot.__soterRateLimiter ??= createLimiter();
  slot.__soterRateLimiter(route, clientIp(req));
}
