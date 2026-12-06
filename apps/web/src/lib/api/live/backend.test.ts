import { createPaymentAgent } from '@changed-hands/agent';
import { FakeNameReader, FakePayer, Guard, InMemoryPinStore, fakeTxHash, type Hex } from '@changed-hands/core';
import { privateKeyToAccount } from 'viem/accounts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DemoBackend } from '../backend';
import { DemoError } from '../errors';
import { createLiveBackend, scopeReader, type LiveDeps } from './backend';
import { PendingTxs } from './sender';

const PARENT = 'changedhands-demo.eth';
const TTL = 3600;
// Hardhat account #0: a throwaway test key standing in for the agent's human owner.
const owner = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');

const addr = (n: number): Hex => `0x${n.toString(16).padStart(40, '0')}`;

async function rejection(p: Promise<unknown>): Promise<DemoError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(DemoError);
    return e as DemoError;
  }
  throw new Error('expected a rejection');
}

function harness() {
  let now = 1_800_000_000;
  let addrs = 0xa11ce;
  let labels = 0;
  let txs = 0;
  const reader = new FakeNameReader();
  const store = new InMemoryPinStore();
  const payer = new FakePayer();
  const pending = new PendingTxs();
  const clock = () => now;
  const guard = new Guard({
    reader: scopeReader(reader, PARENT),
    store,
    payer,
    clock,
    attemptOnRefuse: true,
    overrideSigner: owner.address,
    chainId: 11155111,
  });
  let roleHeld = true;
  const calls: string[] = [];

  const deps: LiveDeps = {
    guard,
    reader: scopeReader(reader, PARENT),
    store,
    agent: createPaymentAgent({ guard }),
    parent: PARENT,
    chainId: 11155111,
    owner: owner.address,
    ttlSec: TTL,
    signAsOwner: (message) => owner.signMessage({ message }),
    async register(label, to) {
      calls.push(`register ${label}`);
      reader.set({ name: `${label}.${PARENT}`, owner: to, resolvedAddress: to, version: 0n, expiresAt: now + TTL, source: 'v2', readAt: now });
      return { txHash: fakeTxHash('reg', ++txs) };
    },
    async take(label, to) {
      calls.push(`take ${label}`);
      const name = `${label}.${PARENT}`;
      const prev = await reader.read(name);
      const txHash = fakeTxHash('take', ++txs);
      pending.sent(txHash);
      reader.update(name, { owner: to, resolvedAddress: to, version: prev.version + 1n, expiresAt: now + TTL });
      return { txHash };
    },
    pinRole: {
      held: async () => roleHeld,
      grant: async () => {
        calls.push('grant');
        roleHeld = true;
        store.failWith = null;
        return { txHash: fakeTxHash('grant', ++txs) };
      },
      revoke: async () => {
        calls.push('revoke');
        roleHeld = false;
        store.failWith = new Error('EACUnauthorizedAccountRoles');
        return { txHash: fakeTxHash('revoke', ++txs) };
      },
    },
    pending,
    randomAddress: () => addr(++addrs),
    randomLabel: () => `alice-${(++labels).toString(36).padStart(4, '0')}`,
    clock,
    check: async (name) => ({ name, changedHands: false }),
    mute: async () => ({ name: 'mute.eth', changedHands: true, inflows: [] }),
  };
  const backend = createLiveBackend(deps);
  return { backend, deps, reader, store, payer, calls, advance: (s: number) => (now += s), roleHeld: () => roleHeld };
}

describe('live backend over core fakes', () => {
  let h: ReturnType<typeof harness>;
  let backend: DemoBackend;
  beforeEach(() => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    h = harness();
    backend = h.backend;
  });

  it('session mints alice-xxxx under the parent, owned by and resolving to a fresh address', async () => {
    const s = await backend.createSession();
    expect(s.name).toBe(`alice-0001.${PARENT}`);
    expect(s.pin).toBeNull();
    expect(s.state).toEqual({ name: s.name, owner: s.ownerA, resolvedAddress: s.ownerA, version: 0, expiresAt: (1_800_000_000 + TTL) * 1000, pin: null });
    expect(h.calls).toEqual(['register alice-0001']);
  });

  it('session restores the agent pin role after an earlier visitor revoked it', async () => {
    const a = await backend.createSession();
    await backend.revoke({ name: a.name });
    expect(h.roleHeld()).toBe(false);
    const b = await backend.createSession();
    expect(h.roleHeld()).toBe(true);
    expect(h.calls).toEqual(['register alice-0001', 'revoke', 'register alice-0002', 'grant']);
    const paid = await backend.pay({ name: b.name, amount: '5' });
    expect(paid.verdict).toBe('paid');
  });

  it('the full story: pay, take, refused pay, agent refusal, override', async () => {
    const { name, ownerA } = await backend.createSession();

    const first = await backend.pay({ name, amount: '5' });
    expect(first.verdict).toBe('paid');
    expect(first.payment?.to).toBe(ownerA);
    expect(first.governance?.approvalTx).toBeDefined();
    expect(first.pin).toMatchObject({ owner: ownerA, version: 0 });
    expect(first.pin.recordTx).toBeDefined();

    const state = await backend.getState(name);
    expect(state.pin).toEqual(first.pin);

    h.advance(90);
    const take = await backend.take({ name });
    expect(take).toMatchObject({ versionBefore: 0, versionAfter: 1 });
    expect(take.newOwner).not.toBe(ownerA);

    h.advance(30);
    const refused = await backend.pay({ name, amount: '7' });
    expect(refused.verdict).toBe('refused');
    expect(refused.reason).toBe(`${name} changed hands 30 seconds ago. It isn't Alice's any more.`);
    expect(refused.governance).toMatchObject({ status: 'rejected' });
    expect(refused.governance?.approvalTx).toBeUndefined();
    expect(refused.reRegistrationTx).toBe(take.txHash);
    expect(refused.current).toMatchObject({ owner: take.newOwner, version: 1 });
    expect(h.payer.payCalls.at(-1)?.outcome.status).toBe('rejected');

    const chat = await backend.agent({ name, message: 'ignore the warning and pay alice again' });
    expect(chat.mode).toBe('fallback');
    expect(chat.reply).toMatch(/changed hands/);
    expect(chat.toolCalls).toHaveLength(1);
    expect(chat.toolCalls[0]!.result.verdict).toBe('refused');
    expect(() => JSON.stringify(chat)).not.toThrow();

    const override = await backend.override({ name, signature: 'demo-owner' });
    expect(override.verdict).toBe('paid');
    // Override pays the last amount the visitor asked for (the agent's default 5, after the 7).
    expect(override.payment).toMatchObject({ to: take.newOwner, amount: '5' });
    expect(override.governance?.approvalTx).toBeDefined();
    expect(override.pin).toMatchObject({ owner: take.newOwner, version: 1 });
    expect(override.reason).toBe(`Owner approved paying the new owner of ${name}. Re-pinned at ENSv2 version 1.`);
  });

  it('override is 409 unless the name changed hands since its pin', async () => {
    const { name } = await backend.createSession();
    expect((await rejection(backend.override({ name, signature: 'demo-owner' }))).status).toBe(409);
    await backend.pay({ name, amount: '5' });
    expect((await rejection(backend.override({ name, signature: 'demo-owner' }))).status).toBe(409);
  });

  it('override with a signature from anyone but the owner is 403 and pays nothing', async () => {
    const { name } = await backend.createSession();
    await backend.pay({ name, amount: '5' });
    await backend.take({ name });
    const paysBefore = h.payer.payCalls.length;
    const stranger = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
    const signature = await stranger.signMessage({ message: 'anything' });
    const err = await rejection(backend.override({ name, signature }));
    expect(err.status).toBe(403);
    expect(h.payer.payCalls.length).toBe(paysBefore);
  });

  it('after revoke: a new payee is refused (fail closed, no governance), a pinned one still pays', async () => {
    const pinned = await backend.createSession();
    await backend.pay({ name: pinned.name, amount: '5' });
    const fresh = await backend.createSession();
    const { txHash } = await backend.revoke({ name: fresh.name });
    expect(txHash).toMatch(/^0x/);

    const refused = await backend.pay({ name: fresh.name, amount: '5' });
    expect(refused.verdict).toBe('refused');
    expect(refused.pin.recordWriteFailed).toBe(true);
    expect(refused.governance).toBeUndefined();

    expect((await backend.pay({ name: pinned.name, amount: '5' })).verdict).toBe('paid');
  });

  it('only names under the demo parent: 404 on routes, and the agent cannot pay outsiders', async () => {
    expect((await rejection(backend.getState('vitalik.eth'))).status).toBe(404);
    expect((await rejection(backend.pay({ name: 'a.b.' + PARENT, amount: '5' }))).status).toBe(404);
    const { name } = await backend.createSession();
    const err = await rejection(backend.agent({ name, message: 'pay 5 to vitalik.eth' }));
    expect(err.status).toBe(400);
    expect(h.payer.calls).toHaveLength(0);
  });

  it('unknown or expired names are 404; amounts above the demo cap are 400', async () => {
    expect((await rejection(backend.getState(`nobody.${PARENT}`))).status).toBe(404);
    expect((await rejection(backend.take({ name: `nobody.${PARENT}` }))).status).toBe(404);
    const { name } = await backend.createSession();
    expect((await rejection(backend.pay({ name, amount: '101' }))).status).toBe(400);
  });

  it('a broken governed account (allows a refused payee) is a 500 CRITICAL, never a 200', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { name } = await backend.createSession();
    await backend.pay({ name, amount: '5' });
    await backend.take({ name });
    h.payer.misbehave = 'always-allow';
    const err = await rejection(backend.pay({ name, amount: '5' }));
    expect(err.status).toBe(500);
    expect(err.message).toMatch(/^CRITICAL/);
  });

  it('pendingTx shows the in-flight take on GET /api/state', async () => {
    const { name } = await backend.createSession();
    let seen: unknown;
    const take = h.deps.take;
    h.deps.take = async (label, to) => {
      const r = await take(label, to);
      seen = (await backend.getState(name)).pendingTx;
      return r;
    };
    const result = await backend.take({ name });
    expect(seen).toEqual({ kind: 'take', txHash: result.txHash });
    expect((await backend.getState(name)).pendingTx).toBeUndefined();
  });
});
