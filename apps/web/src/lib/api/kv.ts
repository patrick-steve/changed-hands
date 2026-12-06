/**
 * Shared demo storage: Upstash Redis over its REST API, with plain fetch.
 *
 * On Vercel every API route is its own serverless function, so anything kept
 * in process memory is invisible to the other routes (and to other
 * instances of the same route). Demo state that must survive that goes to
 * Redis when it is configured:
 *
 *   KV_REST_API_URL + KV_REST_API_TOKEN              (Vercel's Upstash integration)
 *   UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (a plain Upstash database)
 *
 * With neither set, callers fall back to in-process memory (tests, local dev).
 *
 * Each command is one POST of a JSON array (["SET", key, value, "EX", "7200"])
 * to the base URL with `Authorization: Bearer <token>`. A command that fails
 * or takes longer than 3 s throws DemoError 503 "Demo storage is busy, try
 * again", never a crash.
 */
import { DemoError } from './errors';

export const STORAGE_BUSY = 'Demo storage is busy, try again';
/** Demo keys expire after 2 hours. */
export const KV_TTL_SEC = 2 * 60 * 60;
export const KV_TIMEOUT_MS = 3_000;

export interface RedisConfig {
  url: string;
  token: string;
}

/** Redis REST credentials from env (Vercel integration first), or null when unset. */
export function redisConfigFromEnv(env: Record<string, string | undefined> = process.env): RedisConfig | null {
  if (env.KV_REST_API_URL && env.KV_REST_API_TOKEN) {
    return { url: env.KV_REST_API_URL, token: env.KV_REST_API_TOKEN };
  }
  if (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN) {
    return { url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN };
  }
  return null;
}

export interface RedisClient {
  /** Run one command; resolves to the REST API's `result` (null for a missing key). */
  command(args: string[]): Promise<unknown>;
}

export interface RedisClientOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function createRedisClient(cfg: RedisConfig, options: RedisClientOptions = {}): RedisClient {
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? KV_TIMEOUT_MS;
  return {
    async command(args) {
      try {
        const res = await fetchImpl(cfg.url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(args),
          signal: AbortSignal.timeout(timeoutMs),
          cache: 'no-store',
        });
        const body = (await res.json().catch(() => ({}))) as { result?: unknown; error?: unknown };
        if (!res.ok || body.error !== undefined) {
          throw new Error(`HTTP ${res.status}${body.error !== undefined ? `: ${String(body.error)}` : ''}`);
        }
        return body.result ?? null;
      } catch (e) {
        // Never log the URL or token; the command name is enough.
        console.error(`[kv] redis ${args[0]} failed`, e instanceof Error ? e.message : String(e));
        throw new DemoError(503, STORAGE_BUSY);
      }
    },
  };
}

/** GET a JSON value; undefined when missing or unreadable. */
export async function kvGetJson<T>(client: RedisClient, key: string): Promise<T | undefined> {
  const raw = await client.command(['GET', key]);
  if (typeof raw !== 'string') return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

/** SET a JSON value with the demo TTL. */
export async function kvSetJson(client: RedisClient, key: string, value: unknown, ttlSec = KV_TTL_SEC): Promise<void> {
  await client.command(['SET', key, JSON.stringify(value), 'EX', String(ttlSec)]);
}

let shared: RedisClient | null | undefined;

/** The process-wide Redis client from env, or null when no Redis is configured. */
export function getSharedRedis(): RedisClient | null {
  if (shared === undefined) {
    const cfg = redisConfigFromEnv();
    shared = cfg ? createRedisClient(cfg) : null;
  }
  return shared;
}
