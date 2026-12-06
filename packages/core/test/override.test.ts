import { privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';
import { FakeNameReader, FakePayer, InMemoryPinStore } from '../src/fakes';
import { Guard } from '../src/guard';
import { DEFAULT_CHAIN_ID, NothingToOverrideError, OverrideRejectedError, overrideMessage } from '../src/override';
import type { Hex } from '../src/types';
import { ALICE, ALICE_HOT, BOB, NAME, NOW, snapshot } from './helpers';

// Well-known throwaway test keys (anvil accounts 0 and 1). Never funded on any real network.
const owner = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const stranger = privateKeyToAccount('0x59c6995e998f97a5a0044966f0934686d1dcce66e2b0bb5e3e2e5f14fa81b06e');

function setup(opts: { overrideSigner?: Hex | null } = {}) {
  const reader = new FakeNameReader([snapshot()]);
  const store = new InMemoryPinStore();
  const payer = new FakePayer();
  const signer = opts.overrideSigner === null ? undefined : (opts.overrideSigner ?? owner.address);
  const guard = new Guard({ reader, store, payer, clock: () => NOW, ...(signer ? { overrideSigner: signer } : {}) });
  return { reader, store, payer, guard };
}

/** Pin to Alice, then Bob re-registers the name (version 1 → 2). */
async function pinThenTake(s: ReturnType<typeof setup>) {
  await s.guard.safePay(NAME, '5');
  s.reader.update(NAME, { owner: BOB, resolvedAddress: BOB, version: 2n });
}

async function expectRejectedWithoutPaying(s: ReturnType<typeof setup>, p: Promise<unknown>, match: RegExp) {
  const before = s.payer.calls.length;
  const writes = s.store.writes.length;
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(OverrideRejectedError);
  expect((err as Error).message).toMatch(match);
  expect(s.payer.calls.length).toBe(before); // no allow, no pay
  expect(s.store.writes.length).toBe(writes); // no re-pin
  expect(s.payer.allowlisted(BOB)).toBe(false);
}

describe('overrideMessage', () => {
  it('builds the exact string, normalising name and owner', () => {
    expect(overrideMessage(' Alice.Demo.ETH ', '0xB0B0000000000000000000000000000000000003', 2n)).toBe(
      'soter:override:11155111:alice.demo.eth:0xb0b0000000000000000000000000000000000003:2',
    );
  });

  it('binds the chain id (default Sepolia 11155111)', () => {
    expect(overrideMessage(NAME, BOB, 2n, 1)).toBe('soter:override:1:alice.demo.eth:0xb0b0000000000000000000000000000000000003:2');
    expect(overrideMessage(NAME, BOB, 2n)).toBe(overrideMessage(NAME, BOB, 2n, DEFAULT_CHAIN_ID));
    expect(DEFAULT_CHAIN_ID).toBe(11155111);
  });
});

describe('Guard: owner-signed override', () => {
  it('valid signature over the current owner and version: re-pins, allowlists and pays the new owner', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    const r = await s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } });

    expect(r.verdict).toBe('paid');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
    expect(r.override).toEqual({ signer: owner.address });
    expect(r.reason).toBe(
      "alice.demo.eth changed hands: re-registered (version 1 → 2); paying the new owner on the agent owner's signed override",
    );
    expect(r.pin).toMatchObject({ owner: BOB, resolvedAddress: BOB, version: 2n });
    expect(await s.store.get(NAME)).toEqual(r.pin);
    expect(s.payer.allowCalls.map((c) => c.to)).toEqual([ALICE, BOB]);
    expect(r.payment).toMatchObject({ to: BOB, amount: '5' });
    expect(r.governance).toMatchObject({ status: 'allowed', reason: 'COMPLETED' });

    // After the override the new pin governs: the next payment is a plain pay.
    expect((await s.guard.safePay(NAME, '5')).decision.kind).toBe('pay');
  });

  it('a fullwidth spelling of the name verifies against the normalised message', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    const r = await s.guard.safePay('ａlice.demo.eth', '5', { overrideBy: { signature, signer: owner.address } });
    expect(r.verdict).toBe('paid');
    expect(overrideMessage('ａlice.demo.eth', BOB, 2n)).toBe(overrideMessage(NAME, BOB, 2n));
  });

  it('an override on an invalid name is refused without paying', async () => {
    const s = setup();
    const signature = await owner.signMessage({ message: 'anything' });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay('al ice.demo.eth', '5', { overrideBy: { signature, signer: owner.address } }),
      /not a valid ENS name/,
    );
  });

  it('a valid override whose re-pin fails is refused (PIN_WRITE_FAILED) and pays nobody', async () => {
    const s = setup();
    await pinThenTake(s);
    s.store.failWith = new Error('role revoked');
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    const r = await s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } });
    expect(r.verdict).toBe('refused');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'PIN_WRITE_FAILED' });
    expect(r.override).toBeUndefined();
    expect(s.payer.allowlisted(BOB)).toBe(false);
    expect(s.payer.payCalls).toHaveLength(1);
  });

  it('accepts the signer address in any case', async () => {
    const s = setup({ overrideSigner: owner.address.toLowerCase() as Hex });
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    const r = await s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } });
    expect(r.verdict).toBe('paid');
  });

  it('a valid override also confirms a transfer warning', async () => {
    const s = setup();
    await s.guard.safePay(NAME, '5');
    s.reader.update(NAME, { owner: BOB, resolvedAddress: BOB });
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 1n) });
    const r = await s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } });
    expect(r.decision.kind).toBe('warn');
    expect(r.verdict).toBe('paid');
    expect(r.pin).toMatchObject({ owner: BOB, version: 1n });
  });

  it('wrong signer: a stranger signing and claiming to be themselves is refused', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await stranger.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: stranger.address } }),
      /is not the owner allowed to override/,
    );
  });

  it("wrong signer: a stranger's signature claiming to be the owner is refused", async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await stranger.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /not the owner's signature/,
    );
  });

  it('wrong message: a signature over another name is refused', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage('bob.demo.eth', BOB, 2n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /not the owner's signature over "soter:override:11155111:alice.demo.eth:0xb0b0/,
    );
  });

  it('wrong message: a signature for a different owner is refused', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, ALICE_HOT, 2n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /not the owner's signature/,
    );
  });

  it('wrong message: a free-form signature is refused', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: 'yes, pay alice' });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /not the owner's signature/,
    );
  });

  it('stale version: a signature for version 2 does not unlock a later re-registration (version 3)', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    s.reader.update(NAME, { version: 3n }); // re-registered again, same new owner
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /not the owner's signature over "soter:override:11155111:alice.demo.eth:0xb0b0000000000000000000000000000000000003:3"/,
    );
  });

  it('wrong chain: a mainnet signature does not unlock the Sepolia guard', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n, 1) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /another chain/,
    );
  });

  it('a guard configured for another chain verifies against that chain id', async () => {
    const reader = new FakeNameReader([snapshot()]);
    const payer = new FakePayer();
    const guard = new Guard({ reader, store: new InMemoryPinStore(), payer, clock: () => NOW, overrideSigner: owner.address, chainId: 1 });
    await guard.safePay(NAME, '5');
    reader.update(NAME, { owner: BOB, resolvedAddress: BOB, version: 2n });
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n, 1) });
    expect((await guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } })).verdict).toBe('paid');
  });

  it('a valid override on a payment that needs none is refused and pays nothing', async () => {
    const s = setup();
    await s.guard.safePay(NAME, '5');
    const signature = await owner.signMessage({ message: overrideMessage(NAME, ALICE, 1n) });
    const before = s.payer.calls.length;
    const err = await s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NothingToOverrideError);
    expect(err).toBeInstanceOf(OverrideRejectedError);
    expect((err as Error).message).toMatch(/nothing to override/);
    expect(s.payer.calls.length).toBe(before);
  });

  it('a valid override before any pin (nothing refused yet) is refused and pins nothing', async () => {
    const s = setup();
    const signature = await owner.signMessage({ message: overrideMessage(NAME, ALICE, 1n) });
    const err = await s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NothingToOverrideError);
    expect(s.store.writes).toHaveLength(0);
    expect(s.payer.calls).toHaveLength(0);
  });

  it('two concurrent overrides with the same signature pay exactly once', async () => {
    const s = setup();
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    const opts = { overrideBy: { signature, signer: owner.address } };
    const [a, b] = await Promise.allSettled([s.guard.safePay(NAME, '5', opts), s.guard.safePay(NAME, '5', opts)]);
    expect(a.status === 'fulfilled' && a.value.verdict).toBe('paid');
    expect(b.status === 'rejected' && b.reason).toBeInstanceOf(NothingToOverrideError);
    expect(s.payer.payCalls.filter((c) => c.to === BOB)).toHaveLength(1);
  });

  it('malformed signature is refused', async () => {
    const s = setup();
    await pinThenTake(s);
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature: '0x1234', signer: owner.address } }),
      /malformed signature/,
    );
  });

  it('no overrideSigner configured: every override is refused', async () => {
    const s = setup({ overrideSigner: null });
    await pinThenTake(s);
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /no override signer is configured/,
    );
  });

  it('cannot override an expired name, even with a valid signature', async () => {
    const s = setup();
    await pinThenTake(s);
    s.reader.update(NAME, { expiresAt: NOW - 1 });
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /Override refused: alice\.demo\.eth expired/,
    );
  });

  it('cannot override an unregistered name', async () => {
    const s = setup();
    await pinThenTake(s);
    s.reader.update(NAME, { owner: null });
    const signature = await owner.signMessage({ message: overrideMessage(NAME, BOB, 2n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /Override refused: alice\.demo\.eth is not registered/,
    );
  });

  it('an invalid override is rejected even when the payment would have been allowed anyway', async () => {
    const s = setup();
    await s.guard.safePay(NAME, '5');
    const signature = await stranger.signMessage({ message: overrideMessage(NAME, ALICE, 1n) });
    await expectRejectedWithoutPaying(
      s,
      s.guard.safePay(NAME, '5', { overrideBy: { signature, signer: owner.address } }),
      /not the owner's signature/,
    );
  });
});
