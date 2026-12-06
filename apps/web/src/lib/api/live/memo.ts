/**
 * Small per-name notes the live backend needs across serverless instances,
 * kept in Redis when configured (see `../kv.ts`) and always in memory too.
 *
 *   lastAmount  what override pays (the amount of the last pay for the name)
 *   takeTx      the relayer's re-registration tx (the refusal's link)
 *   recordTx    the tx that wrote the effective pin record (the pin's link)
 *
 * None of these is a source of truth (owner, version, expiry and pins come
 * from the chain), so the store is best-effort: a Redis failure is logged
 * by the client and never fails a route (a pay may already have moved
 * money). Reads prefer Redis (another instance may have written it) and
 * fall back to this instance's memory on a miss or an error.
 */
import { KV_TTL_SEC, type RedisClient } from '../kv';

export type MemoField = 'lastAmount' | 'takeTx' | 'recordTx';

export interface LiveMemo {
  get(name: string, field: MemoField): Promise<string | undefined>;
  set(name: string, field: MemoField, value: string): Promise<void>;
}

export const memoKey = (name: string, field: MemoField): string => `soter:live:${field}:${name}`;

/** A best-effort memo over `redis`, or memory only when it is null. Never throws. */
export function createLiveMemo(redis: RedisClient | null): LiveMemo {
  const local = new Map<string, string>();
  return {
    async get(name, field) {
      const key = memoKey(name, field);
      if (redis) {
        try {
          const value = await redis.command(['GET', key]);
          if (typeof value === 'string') return value;
        } catch {
          // Already logged by the client; fall back to memory.
        }
      }
      return local.get(key);
    },
    async set(name, field, value) {
      const key = memoKey(name, field);
      local.set(key, value);
      if (!redis) return;
      try {
        await redis.command(['SET', key, value, 'EX', String(KV_TTL_SEC)]);
      } catch {
        // Best-effort: this instance still has it in memory.
      }
    },
  };
}
