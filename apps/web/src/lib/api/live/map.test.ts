import {
  FakeNameReader,
  FakePayer,
  Guard,
  InMemoryPinStore,
  type Hex,
  type NameSnapshot,
  type SafePayResult,
} from '@changed-hands/core';
import { describe, expect, it } from 'vitest';

import { changedHandsReason, secToMs, toNameState, toPayResult, versionToNumber, ZERO_ADDRESS } from './map';

const NAME = 'alice-7k2q.changedhands-demo.eth';
const ALICE: Hex = '0x00000000000000000000000000000000000a11ce';
const BURNER: Hex = '0x000000000000000000000000000000000000b0b0';
const NOW = 1_800_000_000; // unix seconds

function snapshot(patch: Partial<NameSnapshot> = {}): NameSnapshot {
  return {
    name: NAME,
    owner: ALICE,
    resolvedAddress: ALICE,
    version: 0n,
    expiresAt: NOW + 3600,
    source: 'v2',
    readAt: NOW,
    ...patch,
  };
}

function setup() {
  const reader = new FakeNameReader([snapshot()]);
  const store = new InMemoryPinStore();
  const payer = new FakePayer();
  const guard = new Guard({ reader, store, payer, clock: () => NOW, attemptOnRefuse: true });
  return { reader, store, payer, guard };
}

/** Throws if anything bigint (or otherwise non-JSON) is left in the result. */
const roundTrip = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('toPayResult', () => {
  it('first pay: paid, pin with recordTx, ms timestamps, approvalTx from allow()', async () => {
    const { guard } = setup();
    const r = await guard.safePay(NAME, '5');
    const out = roundTrip(toPayResult(r, { nowSec: NOW }));

    expect(out.verdict).toBe('paid');
    expect(out.pin).toEqual({ name: NAME, owner: ALICE, version: 0, pinnedAt: NOW * 1000, recordTx: r.pinWrite?.txHash });
    expect(out.current).toMatchObject({ name: NAME, owner: ALICE, resolvedAddress: ALICE, version: 0, expiresAt: (NOW + 3600) * 1000 });
    expect(out.current.pin).toEqual(out.pin);
    expect(out.payment).toEqual({ txHash: r.payment!.txHash, amount: '5', to: ALICE });
    expect(out.governance).toEqual({
      status: 'allowed',
      txHash: r.governance!.txHash,
      account: r.governance!.account,
      reason: 'COMPLETED',
      approvalTx: r.allow!.txHash,
    });
    expect(typeof out.current.version).toBe('number');
  });

  it('repeat pay: no approvalTx, keeps the remembered recordTx', async () => {
    const { guard } = setup();
    const first = await guard.safePay(NAME, '5');
    const r = await guard.safePay(NAME, '3');
    const out = toPayResult(r, { nowSec: NOW, recordTx: first.pinWrite?.txHash });
    expect(out.verdict).toBe('paid');
    expect(out.governance?.approvalTx).toBeUndefined();
    expect(out.pin.recordTx).toBe(first.pinWrite?.txHash);
  });

  it('changed hands: composed reason, rejected governance, reRegistrationTx from the take', async () => {
    const { guard, reader } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { owner: BURNER, resolvedAddress: BURNER, version: 1n });
    const r = await guard.safePay(NAME, '5');
    const takeTx: Hex = `0x${'ab'.repeat(32)}`;
    const out = roundTrip(toPayResult(r, { nowSec: NOW, changedAtSec: NOW - 120, takeTx }));

    expect(out.verdict).toBe('refused');
    expect(out.reason).toBe(`${NAME} changed hands 2 minutes ago. It isn't Alice's any more.`);
    expect(out.reason).not.toMatch(/belongs to someone else/);
    expect(out.governance).toMatchObject({ status: 'rejected', reason: 'TargetNotWhitelisted' });
    expect(out.governance?.approvalTx).toBeUndefined();
    expect(out.payment).toBeUndefined();
    expect(out.pin).toMatchObject({ owner: ALICE, version: 0 });
    expect(out.current).toMatchObject({ owner: BURNER, version: 1 });
    expect(out.reRegistrationTx).toBe(takeTx);
  });

  it('refusal with the attempt skipped has no governance field at all', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    // The new owner is already allowlisted (paid once via another name): attempt skipped.
    await payer.allow(BURNER);
    reader.update(NAME, { owner: BURNER, resolvedAddress: BURNER, version: 1n });
    const r = await guard.safePay(NAME, '5');
    expect(r.attemptSkipped).toBeDefined();
    const out = toPayResult(r, { nowSec: NOW, changedAtSec: NOW });
    expect(out.verdict).toBe('refused');
    expect('governance' in out).toBe(false);
    expect(out.reason).toBe(`${NAME} changed hands just now. It isn't Alice's any more.`);
  });

  it('pin write failed (revoked): attempted pin marked recordWriteFailed, no governance, guard reason', async () => {
    const { guard, store } = setup();
    store.failWith = new Error('EACUnauthorizedAccountRoles');
    const r = await guard.safePay(NAME, '5');
    const out = toPayResult(r, { nowSec: NOW });
    expect(out.verdict).toBe('refused');
    expect(out.reason).toBe("Couldn't record the pin (agent's record permission revoked?), so not paying a new payee.");
    expect(out.pin).toEqual({ name: NAME, owner: ALICE, version: 0, pinnedAt: NOW * 1000, recordWriteFailed: true });
    expect(out.current.pin).toBeNull();
    expect(out.governance).toBeUndefined();
  });

  it('override: owner-approved reason and approvalTx', () => {
    const r: SafePayResult = {
      verdict: 'paid',
      decision: { kind: 'refuse', code: 'VERSION_CHANGED', reason: 'x' },
      reason: 'x; paying the new owner on the agent owner\'s signed override',
      pin: { name: NAME, owner: BURNER, resolvedAddress: BURNER, version: 1n, pinnedAt: NOW },
      current: snapshot({ owner: BURNER, resolvedAddress: BURNER, version: 1n }),
      payment: { txHash: `0x${'11'.repeat(32)}`, amount: '5', to: BURNER },
      governance: { status: 'allowed', txHash: `0x${'11'.repeat(32)}`, account: ALICE, reason: 'COMPLETED' },
      allow: { to: BURNER, txHash: `0x${'22'.repeat(32)}` },
      pinWrite: { txHash: `0x${'33'.repeat(32)}` },
      override: { signer: ALICE },
    };
    const out = toPayResult(r, { nowSec: NOW });
    expect(out.reason).toBe(`Owner approved paying the new owner of ${NAME}. Re-pinned at ENSv2 version 1.`);
    expect(out.governance?.approvalTx).toBe(`0x${'22'.repeat(32)}`);
    expect(out.pin).toMatchObject({ owner: BURNER, version: 1, recordTx: `0x${'33'.repeat(32)}` });
  });

  it('drops non-contract fields such as the governed payer bigint bloxTxId', () => {
    const r: SafePayResult = {
      verdict: 'refused',
      decision: { kind: 'refuse', code: 'VERSION_CHANGED', reason: 'x' },
      reason: 'x',
      pin: { name: NAME, owner: ALICE, resolvedAddress: ALICE, version: 0n, pinnedAt: NOW },
      current: snapshot({ owner: BURNER, resolvedAddress: BURNER, version: 1n }),
      governance: { status: 'rejected', txHash: `0x${'44'.repeat(32)}`, account: ALICE, reason: 'NotPinned', bloxTxId: 7n } as SafePayResult['governance'],
    };
    const out = toPayResult(r, { nowSec: NOW });
    expect(() => JSON.stringify(out)).not.toThrow();
    expect(out.governance).toEqual({ status: 'rejected', txHash: `0x${'44'.repeat(32)}`, account: ALICE, reason: 'NotPinned' });
    expect(out.reason).toBe(`${NAME} changed hands recently. It isn't Alice's any more.`);
  });

  it('carries pendingTx into current', async () => {
    const { guard } = setup();
    const r = await guard.safePay(NAME, '5');
    const pendingTx = { kind: 'pay' as const, txHash: `0x${'55'.repeat(32)}` as Hex };
    expect(toPayResult(r, { nowSec: NOW, pendingTx }).current.pendingTx).toEqual(pendingTx);
  });
});

describe('toNameState', () => {
  it('maps null owner / address to the zero address and seconds to ms', () => {
    const s = toNameState(snapshot({ owner: null, resolvedAddress: null, expiresAt: 0 }), null);
    expect(s).toEqual({ name: NAME, owner: ZERO_ADDRESS, resolvedAddress: ZERO_ADDRESS, version: 0, expiresAt: 0, pin: null });
  });
});

describe('number conversions', () => {
  it('versionToNumber accepts bigint, number and decimal strings', () => {
    expect(versionToNumber(3n)).toBe(3);
    expect(versionToNumber('4')).toBe(4);
    expect(versionToNumber(4294967295n)).toBe(4294967295);
    // Folded ancestor versions (parent << 32) stay exact up to 2^53.
    expect(versionToNumber((1n << 32n) | 2n)).toBe(4294967298);
  });

  it('versionToNumber never throws (it runs after money may have moved)', () => {
    expect(versionToNumber(2n ** 64n)).toBe(2 ** 64);
    expect(versionToNumber(-1n)).toBe(0);
    expect(versionToNumber('garbage')).toBe(0);
  });

  it('secToMs', () => {
    expect(secToMs(NOW)).toBe(NOW * 1000);
    expect(secToMs(0)).toBe(0);
  });

  it('changedHandsReason without a known time', () => {
    expect(changedHandsReason(NAME, undefined, NOW)).toBe(`${NAME} changed hands recently. It isn't Alice's any more.`);
  });
});
