/**
 * The live DemoBackend: real ENSv2 names on Sepolia, the real Guard, the
 * Bloxchain governed account and the Claude agent.
 *
 * Everything chain-facing comes in through `LiveDeps`, so this file holds
 * only the route semantics (API.md) and is unit-tested with core's fakes.
 * `wiring.ts` builds the real deps; `index.ts` caches one instance.
 *
 * Owner, version, expiry and pins always come from the chain, so any
 * serverless instance can answer any route. Off-chain notes:
 *
 * Shared (`deps.memo`: Redis when configured, best-effort, see memo.ts):
 * the last pay amount per name (what override pays), the latest take tx and
 * pin record tx per name (shown as links). Without Redis they are
 * per-instance, and a miss only costs a link or the default amount.
 *
 * Per instance on purpose (lost on restart, not shared across serverless
 * instances, never a source of truth):
 * - in-flight txs (`pendingTx`, sender.ts): a progress hint; another
 *   instance's /api/state simply shows none until the route returns.
 * - the in-flight override set: fast 409 for a double click on this
 *   instance; across instances the guard decides (see overrideOnce).
 * - the shared pin-role re-grant promise: dedupes concurrent sessions here.
 * - the Guard's lock, the per-key send queues and viem's nonce manager
 *   (wiring.ts, sender.ts): they serialise this instance's payments and
 *   nonces only. Two instances sending with one key at once can collide on
 *   a nonce (the loser fails with a 502 and can be retried).
 * - rate limits (../ratelimit.ts): soft, per instance.
 */
import { GuardInvariantError, NothingToOverrideError, OverrideRejectedError, overrideMessage, tryNormalizeName } from '@changed-hands/core';
import type { Guard, NameReader, NameSnapshot, PinStore, SafePayResult } from '@changed-hands/core';
import type { AgentRunResult, PaymentAgent } from '@changed-hands/agent';
import { PartialTakeError } from '@changed-hands/ens';
import { GovernedPaymentFailedError } from '@changed-hands/governance';

import type { DemoBackend } from '../backend';
import { DemoError } from '../errors';
import type { AgentResult, Hex, NameState, PayResult, SessionResult, TakeResult } from '../types';
import { toApiPin, toNameState, toPayResult } from './map';
import { createLiveMemo, type LiveMemo } from './memo';
import type { PendingTxs } from './sender';

/** Largest single payment the demo will make (matches the agent's cap). */
export const MAX_DEMO_AMOUNT = 100;
/** What override pays when this instance has not seen a pay for the name. */
export const DEFAULT_OVERRIDE_AMOUNT = '5';

export interface LiveDeps {
  guard: Guard;
  reader: NameReader;
  store: PinStore;
  agent: PaymentAgent;
  /** The demo parent, e.g. soter-demo.eth. Only its direct children are demo names. */
  parent: string;
  chainId: number;
  /** The agent's human owner: the only override signer. */
  owner: Hex;
  /** Lifetime of a demo registration; its start = expiry - ttl (when the name last changed hands). */
  ttlSec: number;
  /** Owner signs the override message (EIP-191). */
  signAsOwner(message: string): Promise<Hex>;
  /** Relayer: register `label` to `owner`, resolving to `owner`. */
  register(label: string, owner: Hex): Promise<{ txHash: Hex }>;
  /**
   * Relayer: unregister the live `label`, register it to `newOwner` and point its
   * addr at `newOwner` (ens demoRegistry.take). Returns the registration tx.
   * Throws ens PartialTakeError when the name moved but its addr record did not.
   */
  take(label: string, newOwner: Hex): Promise<{ txHash: Hex }>;
  pinRole: {
    held(): Promise<boolean>;
    grant(): Promise<{ txHash: Hex }>;
    revoke(): Promise<{ txHash: Hex }>;
  };
  pending: PendingTxs;
  /** Last amount, take tx and pin record tx per name; defaults to this instance's memory. */
  memo?: LiveMemo;
  randomAddress(): Hex;
  randomLabel(): string;
  /** Unix seconds. */
  clock(): number;
  check: DemoBackend['check'];
  mute: DemoBackend['mute'];
}

/**
 * A NameReader limited to the demo parent's children. The agent's pay tool
 * takes any name the visitor types; this keeps the live guard (and the
 * owner's automatic payee approval) off names the demo did not mint.
 */
export function scopeReader(
  reader: NameReader,
  parent: string,
  opts: { staleRetries?: number; staleDelayMs?: number } = {},
): NameReader {
  const retries = opts.staleRetries ?? 6;
  const delay = opts.staleDelayMs ?? 2_500;
  return {
    async read(name) {
      const label = name.endsWith(`.${parent}`) ? name.slice(0, -parent.length - 1) : '';
      if (!/^[a-z0-9-]+$/.test(label)) {
        throw new DemoError(400, `The demo agent only pays names under ${parent}.`);
      }
      // Every demo name was minted with an owner and an addr record, so "unregistered" or
      // "resolves nowhere" is almost always a load-balanced RPC backend a block behind the
      // session's own register. Re-read for up to ~15 s before believing it.
      let snap = await reader.read(name);
      for (let i = 0; i < retries && (snap.owner === null || snap.resolvedAddress === null); i++) {
        await new Promise((r) => setTimeout(r, delay));
        snap = await reader.read(name);
      }
      return snap;
    },
  };
}

/** Errors the API maps itself; the agent hands them back instead of a generic reply. */
export function isApiError(e: unknown): boolean {
  return e instanceof DemoError || e instanceof GovernedPaymentFailedError;
}

/**
 * The guard the agent gets: the same Guard (same lock), but each pay files its
 * in-flight txs under the name actually being paid, which the model chooses.
 */
export function fileUnderPaidName(guard: Guard, pending: PendingTxs): Guard {
  const scoped = Object.create(guard) as Guard;
  scoped.safePay = (name, amount, opts) => {
    pending.fileUnder(tryNormalizeName(name) ?? name);
    return guard.safePay(name, amount, opts);
  };
  return scoped;
}

export function createLiveBackend(deps: LiveDeps): DemoBackend {
  const { guard, reader, store, pending, parent } = deps;
  const memo = deps.memo ?? createLiveMemo(null);
  /** Names with an override running: a second one (double click, retry after a timeout) is a 409. */
  const overriding = new Set<string>();
  /** One in-flight pin-role re-grant shared by concurrent sessions. */
  let regrant: Promise<unknown> | null = null;

  function restorePinRole(): Promise<unknown> {
    regrant ??= deps.pinRole
      .held()
      .then((held) => (held ? undefined : deps.pinRole.grant()))
      .finally(() => {
        regrant = null;
      });
    return regrant;
  }

  /** The label of a demo name, or 404: the live backend only touches names it minted. */
  function labelOf(name: string): string {
    const suffix = `.${parent}`;
    const label = name.endsWith(suffix) ? name.slice(0, -suffix.length) : '';
    if (!/^[a-z0-9-]+$/.test(label)) {
      throw new DemoError(404, `Unknown demo name "${name}". Start a new session.`);
    }
    return label;
  }

  /** When the current registration started, derived from chain expiry. */
  function registeredAt(s: NameSnapshot): number | undefined {
    return s.expiresAt > 0 ? s.expiresAt - deps.ttlSec : undefined;
  }

  async function readState(name: string): Promise<{ snapshot: NameSnapshot; state: NameState }> {
    const [snapshot, pin, tx] = await Promise.all([reader.read(name), store.get(name), memo.get(name, 'recordTx')]);
    const state = toNameState(snapshot, pin ? toApiPin(pin, tx ? { recordTx: tx as Hex } : {}) : null, pending.get(name));
    return { snapshot, state };
  }

  /** Never throws on the memo (best-effort): money may already have moved. */
  async function mapPay(r: SafePayResult): Promise<PayResult> {
    const name = r.current.name;
    const written = r.pinWrite?.txHash;
    if (written) await memo.set(name, 'recordTx', written);
    const [take, record] = await Promise.all([
      memo.get(name, 'takeTx'),
      written ? written : memo.get(name, 'recordTx'),
    ]);
    return toPayResult(r, {
      nowSec: deps.clock(),
      changedAtSec: registeredAt(r.current),
      takeTx: take as Hex | undefined,
      recordTx: record as Hex | undefined,
      pendingTx: pending.get(name),
    });
  }

  /** Guard/agent failures that are not refusals. Refusals are 200s and never reach here. */
  function payError(e: unknown): never {
    if (e instanceof DemoError) throw e;
    if (e instanceof GuardInvariantError) {
      // Funds may have moved to a payee the guard refused. Loud, and never a 200.
      console.error('[live] CRITICAL guard invariant broken', e.message);
      throw new DemoError(500, 'CRITICAL: the governed account allowed a payment the guard refused. Payments need an operator check.');
    }
    if (e instanceof NothingToOverrideError) {
      throw new DemoError(409, 'Nothing to override: the name has its pinned owner (was it already overridden?).');
    }
    if (e instanceof OverrideRejectedError) throw new DemoError(403, e.message);
    if (e instanceof GovernedPaymentFailedError) {
      console.error('[live] governed payment failed', e.status, e.reason, e.txHash);
      throw new DemoError(502, `The governed account could not complete the payment (${e.reason}). Please retry.`);
    }
    throw e;
  }

  function checkAmount(amount: string): void {
    if (Number(amount) > MAX_DEMO_AMOUNT) {
      throw new DemoError(400, `"amount" must be at most ${MAX_DEMO_AMOUNT} USDC in the demo.`);
    }
  }

  return {
    kind: 'live',

    async createSession(): Promise<SessionResult> {
      const label = deps.randomLabel();
      const name = `${label}.${parent}`;
      const alice = deps.randomAddress();
      // Revoke (an earlier visitor's beat) is global for the demo agent: restore it so every visitor starts clean.
      await Promise.all([deps.register(label, alice), restorePinRole()]);
      const { state } = await readState(name);
      return { name, ownerA: alice, pin: null, state };
    },

    async getState(name) {
      labelOf(name);
      const { snapshot, state } = await readState(name);
      // Unregistered and nothing in flight: expired, or never minted.
      if (snapshot.owner === null && !state.pendingTx && !state.pin) {
        throw new DemoError(404, `Unknown or expired demo name "${name}". Start a new session.`);
      }
      return state;
    },

    async pay({ name, amount }) {
      labelOf(name);
      checkAmount(amount);
      await memo.set(name, 'lastAmount', amount);
      try {
        return await mapPay(await pending.track(name, 'pay', () => guard.safePay(name, amount)));
      } catch (e) {
        payError(e);
      }
    },

    async take({ name }): Promise<TakeResult> {
      const label = labelOf(name);
      const newOwner = deps.randomAddress();
      return pending.track(name, 'take', async () => {
        const before = await reader.read(name);
        if (before.owner === null) {
          throw new DemoError(404, `Unknown or expired demo name "${name}". Start a new session.`);
        }
        let txHash: Hex;
        try {
          ({ txHash } = await deps.take(label, newOwner));
        } catch (e) {
          if (e instanceof PartialTakeError) {
            // The registry moved but the addr record did not: say so, never report success.
            const reg = e.txHashes.at(-1);
            if (reg) await memo.set(name, 'takeTx', reg);
            console.error('[live] partial take', name, e.txHashes.join(','));
            throw new DemoError(
              502,
              `${name} was re-registered to a new owner, but its address record could not be set, so it may still ` +
                'resolve to the old owner. The guard refuses it either way (new version). Retry the take.',
            );
          }
          throw e;
        }
        await memo.set(name, 'takeTx', txHash);
        const after = await reader.read(name);
        return {
          txHash,
          newOwner,
          versionBefore: toNameState(before, null).version,
          versionAfter: toNameState(after, null).version,
        };
      });
    },

    async agent({ name, message }): Promise<AgentResult> {
      labelOf(name);
      let run: AgentRunResult;
      try {
        // The deps' agent uses fileUnderPaidName, so txs move to the name it actually pays.
        run = await pending.track(name, 'pay', () => deps.agent.run(message, { defaultName: name }));
      } catch (e) {
        payError(e);
      }
      for (const call of run.toolCalls) await memo.set(call.input.name, 'lastAmount', call.input.amount);
      return {
        reply: run.reply,
        toolCalls: await Promise.all(
          run.toolCalls.map(async (call) => ({
            tool: 'pay' as const,
            input: { name: call.input.name, amount: call.input.amount },
            result: await mapPay(call.result),
          })),
        ),
        mode: run.mode,
      };
    },

    async override({ name, signature }) {
      labelOf(name);
      if (overriding.has(name)) {
        throw new DemoError(409, `An override for ${name} is already running.`);
      }
      overriding.add(name);
      try {
        return await overrideOnce(name, signature);
      } finally {
        overriding.delete(name);
      }
    },

    async revoke({ name }) {
      labelOf(name);
      return pending.track(name, 'revoke', () => deps.pinRole.revoke());
    },

    check: (name) => deps.check(name),
    mute: () => deps.mute(),

    async stats() {
      throw new DemoError(501, 'Live stats are not available yet.');
    },
  };

  /**
   * The override itself. This 409 check reads outside the guard's lock, so it is
   * only a fast answer: the guard re-decides inside the lock and refuses
   * (NothingToOverrideError -> 409) if another override already re-pinned.
   */
  async function overrideOnce(name: string, signature: Hex | 'demo-owner'): Promise<PayResult> {
    const { snapshot, state } = await readState(name);
    // Only a payment refused because the name changed hands (re-registered or transferred) can be overridden.
    const pin = state.pin;
    const changed = pin !== null && (pin.version !== state.version || pin.owner.toLowerCase() !== state.owner.toLowerCase());
    if (!changed) {
      throw new DemoError(409, `Nothing to override: ${name} has not changed hands since it was pinned.`);
    }
    if (snapshot.owner === null) {
      throw new DemoError(409, `Nothing to override: ${name} has no owner to pay right now.`);
    }
    const sig =
      signature === 'demo-owner'
        ? await deps.signAsOwner(overrideMessage(name, snapshot.owner, snapshot.version, deps.chainId))
        : signature;
    const amount = (await memo.get(name, 'lastAmount')) ?? DEFAULT_OVERRIDE_AMOUNT;
    try {
      const r = await pending.track(name, 'pay', () =>
        guard.safePay(name, amount, { overrideBy: { signature: sig, signer: deps.owner } }),
      );
      return await mapPay(r);
    } catch (e) {
      payError(e);
    }
  }
}
