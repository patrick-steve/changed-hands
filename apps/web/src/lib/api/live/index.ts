/**
 * The live backend singleton (DEMO_MOCK=0).
 *
 * Built once per server instance and parked on globalThis, so every route
 * bundle and dev hot reload shares the same clients, nonce queues and, most
 * importantly, the same Guard (its lock is per instance).
 *
 * If the config is incomplete every demo route answers 503
 * `{ error: "Live demo not configured" }` instead of crashing. Unexpected
 * chain errors become 502 with a friendly message; the server log gets a
 * redacted message (RPC URLs, which may embed provider keys, are replaced).
 */
import type { DemoBackend } from '../backend';
import { DemoError } from '../errors';
import { createLiveBackend } from './backend';
import { LIVE_NOT_CONFIGURED, LiveNotConfiguredError, parseLiveConfig } from './config';
import { createSepoliaDeps } from './wiring';

const BUSY = 'Sepolia is slow or unreachable right now. Please retry.';

/** Replace URLs (and the configured RPC URL) in a message before logging it. */
export function redact(message: string, secrets: string[] = []): string {
  let out = message;
  for (const s of secrets) if (s) out = out.split(s).join('[redacted]');
  return out.replace(/https?:\/\/[^\s"')]+/g, '[url]');
}

/**
 * Wrap every method: DemoErrors pass through; anything else is logged
 * (redacted) and becomes a 502, so raw RPC errors never reach the client.
 */
export function guardErrors(backend: DemoBackend, secrets: string[] = []): DemoBackend {
  const wrapped = { kind: backend.kind } as DemoBackend;
  for (const key of Object.keys(backend) as (keyof DemoBackend)[]) {
    const fn = backend[key];
    if (typeof fn !== 'function') continue;
    (wrapped as unknown as Record<string, unknown>)[key] = async (...args: unknown[]) => {
      try {
        return await (fn as (...a: unknown[]) => Promise<unknown>).apply(backend, args);
      } catch (e) {
        if (e instanceof DemoError) throw e;
        const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
        console.error(`[live] ${String(key)} failed`, redact(message, secrets));
        throw new DemoError(502, BUSY);
      }
    };
  }
  return wrapped;
}

/** Every method answers 503 "Live demo not configured". */
function notConfigured(): DemoBackend {
  const fail = async (): Promise<never> => {
    throw new DemoError(503, LIVE_NOT_CONFIGURED);
  };
  return {
    kind: 'live',
    createSession: fail,
    getState: fail,
    pay: fail,
    take: fail,
    agent: fail,
    override: fail,
    revoke: fail,
    check: fail,
    mute: fail,
    stats: fail,
  };
}

function build(): DemoBackend {
  try {
    const cfg = parseLiveConfig();
    return guardErrors(createLiveBackend(createSepoliaDeps(cfg)), [cfg.rpcUrl, cfg.deployerKey.slice(2), cfg.agentKey.slice(2)]);
  } catch (e) {
    if (e instanceof LiveNotConfiguredError) {
      console.error(`[live] ${LIVE_NOT_CONFIGURED}: ${e.detail}`);
    } else {
      console.error('[live] failed to start the live backend', redact(e instanceof Error ? e.message : String(e)));
    }
    return notConfigured();
  }
}

const slot = globalThis as typeof globalThis & { __changedHandsLiveBackend?: DemoBackend };

export function getLiveBackend(): DemoBackend {
  slot.__changedHandsLiveBackend ??= build();
  return slot.__changedHandsLiveBackend;
}
