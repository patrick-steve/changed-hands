import { describe, expect, it } from 'vitest';
import { FakeNameReader, FakePayer, InMemoryPinStore, fakeTxHash } from '../src/fakes';
import type { Hex } from '../src/types';
import { ALICE, BOB, NAME, pinOf, snapshot } from './helpers';

describe('fakeTxHash', () => {
  it('is a deterministic 32-byte hex string', () => {
    const h = fakeTxHash('pay', 1);
    expect(h).toMatch(/^0x[0-9a-f]{64}$/);
    expect(fakeTxHash('pay', 1)).toBe(h);
    expect(fakeTxHash('pay', 2)).not.toBe(h);
  });
});

describe('InMemoryPinStore', () => {
  it('stores and returns pins by normalised name, as copies', async () => {
    const store = new InMemoryPinStore();
    const { txHash } = await store.put(pinOf({ name: ' Alice.Demo.ETH ' }));
    expect(txHash).toMatch(/^0x[0-9a-f]{64}$/);
    const got = await store.get(NAME);
    expect(got).toEqual(pinOf());
    got!.version = 99n;
    expect((await store.get(NAME))!.version).toBe(1n);
    expect(store.writes).toHaveLength(1);
  });

  it('returns null for an unknown name', async () => {
    expect(await new InMemoryPinStore().get(NAME)).toBeNull();
  });

  it('fails writes when failWith is set (revoked role) and keeps the old pin', async () => {
    const store = new InMemoryPinStore([pinOf()]);
    store.failWith = new Error('AccessDenied: role revoked');
    await expect(store.put(pinOf({ version: 2n }))).rejects.toThrow('role revoked');
    expect((await store.get(NAME))!.version).toBe(1n);
    expect(store.writes).toHaveLength(0);
  });
});

describe('FakeNameReader', () => {
  it('returns the snapshot the test set, and records reads', async () => {
    const reader = new FakeNameReader([snapshot()]);
    expect(await reader.read('ALICE.demo.eth')).toEqual(snapshot());
    expect(reader.reads).toEqual([NAME]);
  });

  it('update() patches state, e.g. a re-registration', async () => {
    const reader = new FakeNameReader([snapshot()]);
    reader.update(NAME, { owner: BOB, resolvedAddress: BOB, version: 2n });
    expect(await reader.read(NAME)).toMatchObject({ owner: BOB, version: 2n });
  });

  it('update() on an unknown name throws', () => {
    expect(() => new FakeNameReader().update(NAME, { version: 2n })).toThrow('call set() first');
  });

  it('reads unknown names as unregistered', async () => {
    expect(await new FakeNameReader().read('nobody.eth')).toMatchObject({ name: 'nobody.eth', owner: null, resolvedAddress: null });
  });

  it('can simulate a read failure', async () => {
    const reader = new FakeNameReader([snapshot()]);
    reader.failWith = new Error('RPC timeout');
    await expect(reader.read(NAME)).rejects.toThrow('RPC timeout');
  });
});

describe('FakePayer', () => {
  it('rejects non-allowlisted payees with TargetNotWhitelisted', async () => {
    const payer = new FakePayer();
    const out = await payer.pay(BOB, '5');
    expect(out).toMatchObject({ status: 'rejected', reason: 'TargetNotWhitelisted', account: payer.account });
    expect(out.txHash).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('allows allowlisted payees with COMPLETED, case-insensitively', async () => {
    const payer = new FakePayer();
    await payer.allow(ALICE);
    const out = await payer.pay(ALICE.toUpperCase().replace('0X', '0x') as Hex, '5');
    expect(out).toMatchObject({ status: 'allowed', reason: 'COMPLETED' });
  });

  it('accepts an initial allowlist', async () => {
    const payer = new FakePayer({ allowlist: [ALICE] });
    expect(await payer.isAllowed(ALICE)).toBe(true);
    expect(await payer.isAllowed(BOB)).toBe(false);
    expect(payer.allowlisted(BOB)).toBe(false);
  });

  it('records every call in order', async () => {
    const payer = new FakePayer();
    await payer.allow(ALICE);
    await payer.pay(ALICE, '5');
    await payer.pay(BOB, '7');
    expect(payer.calls.map((c) => c.method)).toEqual(['allow', 'pay', 'pay']);
    expect(payer.allowCalls).toEqual([{ method: 'allow', to: ALICE }]);
    expect(payer.payCalls.map((c) => [c.to, c.amount, c.outcome.status])).toEqual([
      [ALICE, '5', 'allowed'],
      [BOB, '7', 'rejected'],
    ]);
  });

  it('misbehave = always-allow pays anyone (for invariant tests)', async () => {
    const payer = new FakePayer();
    payer.misbehave = 'always-allow';
    expect((await payer.pay(BOB, '5')).status).toBe('allowed');
  });
});
