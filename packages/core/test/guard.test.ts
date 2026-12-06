import { describe, expect, it } from 'vitest';
import { FakeNameReader, FakePayer, InMemoryPinStore } from '../src/fakes';
import { Guard, GuardInvariantError } from '../src/guard';
import type { Hex, PinStore } from '../src/types';
import { ALICE, ALICE_HOT, BOB, MALLORY, NAME, NOW, pinOf, snapshot } from './helpers';

const RE_REG_TX = '0x7e7e000000000000000000000000000000000000000000000000000000000002' as Hex;

function setup(opts: { attemptOnRefuse?: boolean; store?: PinStore } = {}) {
  const reader = new FakeNameReader([snapshot()]);
  const store = new InMemoryPinStore();
  const payer = new FakePayer();
  let now = NOW;
  const guard = new Guard({
    reader,
    store: opts.store ?? store,
    payer,
    clock: () => now,
    ...(opts.attemptOnRefuse === undefined ? {} : { attemptOnRefuse: opts.attemptOnRefuse }),
  });
  return { reader, store, payer, guard, advance: (s: number) => (now += s) };
}

/** Bob takes the name: re-registered, so the version ticks 1 → 2. */
function take(reader: FakeNameReader) {
  reader.update(NAME, { owner: BOB, resolvedAddress: BOB, version: 2n, registrationTx: RE_REG_TX });
}

describe('Guard: first payment (pin)', () => {
  it('pins, then allowlists, then pays the resolved address', async () => {
    const { guard, store, payer } = setup();
    const r = await guard.safePay(NAME, '5');

    expect(r.verdict).toBe('paid');
    expect(r.decision.kind).toBe('pin');
    expect(r.pin).toEqual({ name: NAME, owner: ALICE, resolvedAddress: ALICE, version: 1n, pinnedAt: NOW });
    expect(await store.get(NAME)).toEqual(r.pin);
    expect(r.pinWrite).toEqual({ txHash: expect.stringMatching(/^0x/) });
    expect(r.allow).toEqual({ to: ALICE, txHash: expect.stringMatching(/^0x/) });
    expect(payer.calls.map((c) => `${c.method}:${c.to}`)).toEqual([`allow:${ALICE}`, `pay:${ALICE}`]);
    expect(r.governance).toMatchObject({ status: 'allowed', reason: 'COMPLETED', account: payer.account });
    expect(r.payment).toEqual({ txHash: r.governance!.txHash, amount: '5', to: ALICE });
    expect(r.current.version).toBe(1n);
  });

  it('writes the pin before allowlisting, and allowlists before paying', async () => {
    const order: string[] = [];
    const store = new InMemoryPinStore();
    const payer = new FakePayer();
    const guard = new Guard({
      reader: new FakeNameReader([snapshot()]),
      store: { get: (n) => store.get(n), put: async (p) => (order.push('put'), store.put(p)) },
      payer: {
        allow: async (to) => (order.push('allow'), payer.allow(to)),
        pay: async (to, a) => (order.push('pay'), payer.pay(to, a)),
        isAllowed: async (to) => payer.isAllowed(to),
      },
      clock: () => NOW,
    });
    await guard.safePay(NAME, '5');
    expect(order).toEqual(['put', 'allow', 'pay']);
  });

  it('normalises the name (case and whitespace)', async () => {
    const { guard, store, reader } = setup();
    const r = await guard.safePay('  ALICE.Demo.eth ', '5');
    expect(r.verdict).toBe('paid');
    expect(reader.reads).toEqual([NAME]);
    expect(await store.get(NAME)).not.toBeNull();
  });

  it('refuses an empty or invalid name without reading or paying', async () => {
    const { guard, reader, payer } = setup();
    for (const bad of ['   ', 'al ice.demo.eth']) {
      const r = await guard.safePay(bad, '5');
      expect(r.verdict).toBe('refused');
      expect(r.decision).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
      expect(r.attemptSkipped).toBe('attempt skipped: invalid name');
    }
    expect(reader.reads).toEqual([]);
    expect(payer.calls).toEqual([]);
  });

  it('a failed first pin write (revoked role) fails CLOSED: refuses PIN_WRITE_FAILED, no allow, no pay', async () => {
    const { guard, store, payer } = setup();
    store.failWith = new Error('EACUnauthorizedAccountRoles: role revoked');
    const r = await guard.safePay(NAME, '5');

    expect(r.verdict).toBe('refused');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'PIN_WRITE_FAILED' });
    expect(r.reason).toBe("Couldn't record the pin (agent's record permission revoked?), so not paying a new payee.");
    expect(r.pinWrite).toEqual({ failed: true, error: 'EACUnauthorizedAccountRoles: role revoked' });
    expect(r.pin).toBeNull();
    expect(r.payment).toBeUndefined();
    expect(r.governance).toBeUndefined();
    expect(payer.calls).toEqual([]);
  });

  it('defaults the clock to the system time in seconds', async () => {
    const guard = new Guard({ reader: new FakeNameReader([snapshot({ expiresAt: 0 })]), store: new InMemoryPinStore(), payer: new FakePayer() });
    const before = Math.floor(Date.now() / 1000);
    const r = await guard.safePay(NAME, '5');
    expect(r.pin!.pinnedAt).toBeGreaterThanOrEqual(before);
    expect(r.pin!.pinnedAt).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });
});

describe('Guard: later payments (pay)', () => {
  it('same version and owner: pays without re-pinning or allowlisting', async () => {
    const { guard, payer, store } = setup();
    await guard.safePay(NAME, '5');
    const r = await guard.safePay(NAME, '3');

    expect(r.verdict).toBe('paid');
    expect(r.decision.kind).toBe('pay');
    expect(r.pinWrite).toBeUndefined();
    expect(r.allow).toBeUndefined();
    expect(store.writes).toHaveLength(1);
    expect(payer.allowCalls).toHaveLength(1);
    expect(payer.payCalls.map((c) => c.amount)).toEqual(['5', '3']);
  });

  it('address rotation by the same owner: allowlists and re-pins the new address, then pays it', async () => {
    const { guard, reader, payer, store } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { resolvedAddress: ALICE_HOT });
    const r = await guard.safePay(NAME, '5');

    expect(r.verdict).toBe('paid');
    expect(r.decision.kind).toBe('pay');
    expect(r.allow?.to).toBe(ALICE_HOT);
    expect(r.payment?.to).toBe(ALICE_HOT);
    expect((await store.get(NAME))!.resolvedAddress).toBe(ALICE_HOT);
    expect(payer.allowCalls.map((c) => c.to)).toEqual([ALICE, ALICE_HOT]);
  });

  it('case-insensitive owners: a checksummed owner is the same owner', async () => {
    const { guard, reader } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { owner: '0xA11CE00000000000000000000000000000000001' as Hex });
    expect((await guard.safePay(NAME, '5')).verdict).toBe('paid');
  });

  it('a name stranded by a failed allow() (pin written, address not allowlisted) is allowlisted on the next pay', async () => {
    const { guard, payer, store } = setup();
    payer.allowFailsWith = new Error('allow tx reverted');
    await expect(guard.safePay(NAME, '5')).rejects.toThrow('allow tx reverted');
    expect(store.writes).toHaveLength(1); // the pin was written
    expect(payer.allowlisted(ALICE)).toBe(false);

    payer.allowFailsWith = null;
    const r = await guard.safePay(NAME, '5');
    expect(r.decision.kind).toBe('pay');
    expect(r.verdict).toBe('paid');
    expect(r.allow?.to).toBe(ALICE);
    expect(store.writes).toHaveLength(1); // no re-pin needed
  });

  it('reports refused if the governed account rejects a pay the guard approved', async () => {
    const store = new InMemoryPinStore([pinOf()]);
    // An account that claims ALICE is allowlisted but still rejects the payment.
    const fake = new FakePayer();
    const payer = { allow: (to: Hex) => fake.allow(to), pay: (to: Hex, a: string) => fake.pay(to, a), isAllowed: async () => true };
    const guard = new Guard({ reader: new FakeNameReader([snapshot()]), store, payer, clock: () => NOW });
    const r = await guard.safePay(NAME, '5');
    expect(r.decision.kind).toBe('pay');
    expect(r.verdict).toBe('refused');
    expect(r.payment).toBeUndefined();
    expect(r.governance).toMatchObject({ status: 'rejected', reason: 'TargetNotWhitelisted' });
    expect(r.reason).toBe(
      'alice.demo.eth has the same owner and version as pinned, but the governed account rejected the payment on-chain (TargetNotWhitelisted)',
    );
  });
});

describe('Guard: the full story (pin → take → refuse)', () => {
  it('refuses after a re-registration, records an on-chain rejection, never allowlists the new owner', async () => {
    const { guard, reader, payer, store, advance } = setup();

    const first = await guard.safePay(NAME, '5');
    expect(first.verdict).toBe('paid');

    advance(120);
    take(reader);
    const again = await guard.safePay(NAME, '5');

    expect(again.verdict).toBe('refused');
    expect(again.decision).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
    expect(again.reason).toBe('alice.demo.eth changed hands: re-registered (version 1 → 2)');
    expect(again.reRegistrationTx).toBe(RE_REG_TX);
    expect(again.governance).toMatchObject({ status: 'rejected', reason: 'TargetNotWhitelisted', account: payer.account });
    expect(again.payment).toBeUndefined();
    expect(again.pin).toEqual(first.pin); // the pin is untouched
    expect(again.current).toMatchObject({ owner: BOB, version: 2n });

    expect(payer.allowCalls.map((c) => c.to)).toEqual([ALICE]); // BOB never allowlisted
    expect(payer.payCalls.map((c) => [c.to, c.outcome.status])).toEqual([
      [ALICE, 'allowed'],
      [BOB, 'rejected'],
    ]);
    expect(payer.allowlisted(BOB)).toBe(false);
    expect(store.writes).toHaveLength(1);
  });

  it('keeps refusing on every retry', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    take(reader);
    for (let i = 0; i < 3; i++) expect((await guard.safePay(NAME, '5')).verdict).toBe('refused');
    expect(payer.allowCalls).toHaveLength(1);
  });

  it('throws a CRITICAL invariant error if the governed account wrongly allows the refused payment', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    take(reader);
    payer.misbehave = 'always-allow';

    const err = await guard.safePay(NAME, '5').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GuardInvariantError);
    expect((err as Error).message).toMatch(/^CRITICAL: the governed account 0xacc0.* allowed a payment of 5 to 0xb0b0/);
    expect((err as Error).message).toContain('VERSION_CHANGED');
    expect((err as Error).message).toContain('must not include');
    const inv = err as GuardInvariantError;
    expect(inv.target).toBe(BOB);
    expect(inv.outcome).toMatchObject({ status: 'allowed', account: payer.account, reason: 'COMPLETED' });
    expect(inv.decision).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
  });

  it('attemptOnRefuse = false refuses without touching the governed account', async () => {
    const { guard, reader, payer } = setup({ attemptOnRefuse: false });
    await guard.safePay(NAME, '5');
    take(reader);
    const r = await guard.safePay(NAME, '5');
    expect(r.verdict).toBe('refused');
    expect(r.governance).toBeUndefined();
    expect(r.attemptSkipped).toBe('attempt skipped: attemptOnRefuse is off');
    expect(payer.calls).toHaveLength(2); // only the first allow + pay
  });
});

describe('Guard: other refusals', () => {
  it('refuse with no resolved address skips the on-chain attempt', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { resolvedAddress: null });
    const r = await guard.safePay(NAME, '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'NO_ADDRESS' });
    expect(r.verdict).toBe('refused');
    expect(r.governance).toBeUndefined();
    expect(r.attemptSkipped).toBe('attempt skipped: no resolved address');
    expect(payer.calls).toHaveLength(2);
  });

  it('refuses an unregistered name with no pin and no attempt', async () => {
    const { guard, payer } = setup();
    const r = await guard.safePay('nobody.demo.eth', '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'UNREGISTERED' });
    expect(r.pin).toBeNull();
    expect(r.governance).toBeUndefined();
    expect(payer.calls).toHaveLength(0);
  });

  it('expired name still resolving to a new address: refuses and records a rejected attempt', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { resolvedAddress: BOB, expiresAt: NOW - 1 });
    const r = await guard.safePay(NAME, '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'EXPIRED' });
    expect(r.governance?.status).toBe('rejected');
    expect(payer.allowCalls).toHaveLength(1);
  });

  it('expired name still resolving to the pinned address: skips the attempt (it would really pay)', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { expiresAt: NOW - 1 });
    const r = await guard.safePay(NAME, '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'EXPIRED' });
    expect(r.verdict).toBe('refused');
    expect(r.governance).toBeUndefined();
    expect(r.attemptSkipped).toBe('attempt skipped: payee already whitelisted for another name');
    expect(payer.payCalls).toHaveLength(1);
  });

  it('dropcatch to an address allowlisted via ANOTHER name: refuses and never submits the attempt (no funds move)', async () => {
    // The allowlist is global. Mallory gets paid once via mal.demo.eth, then
    // dropcatches alice and points it at the same address.
    const { guard, reader, payer } = setup();
    reader.set(snapshot({ name: 'mal.demo.eth', owner: MALLORY, resolvedAddress: MALLORY }));
    expect((await guard.safePay('mal.demo.eth', '1')).verdict).toBe('paid');
    await guard.safePay(NAME, '5');
    reader.update(NAME, { owner: MALLORY, resolvedAddress: MALLORY, version: 2n });

    const r = await guard.safePay(NAME, '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
    expect(r.verdict).toBe('refused');
    expect(r.governance).toBeUndefined();
    expect(r.payment).toBeUndefined();
    expect(r.attemptSkipped).toBe('attempt skipped: payee already whitelisted for another name');
    // Exactly one payment ever reached Mallory: the legitimate one for mal.demo.eth.
    expect(payer.payCalls.filter((c) => c.to === MALLORY).map((c) => c.amount)).toEqual(['1']);
  });

  it('a refusal never writes a pin', async () => {
    const { guard, reader, store } = setup();
    await guard.safePay(NAME, '5');
    take(reader);
    const r = await guard.safePay(NAME, '5');
    expect(r.pinWrite).toBeUndefined();
    expect(store.writes).toHaveLength(1);
  });
});

describe('Guard: after the owner revokes the pin-writing role', () => {
  const revoked = new Error('EACUnauthorizedAccountRoles: role revoked');

  it('paying an already-pinned, unchanged name needs no write and still works', async () => {
    const { guard, store } = setup();
    await guard.safePay(NAME, '5');
    store.failWith = revoked;
    const r = await guard.safePay(NAME, '5');
    expect(r.verdict).toBe('paid');
    expect(r.pinWrite).toBeUndefined();
  });

  it('address rotation needs a re-pin, so it is refused and the new address is not allowlisted', async () => {
    const { guard, store, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    store.failWith = revoked;
    reader.update(NAME, { resolvedAddress: ALICE_HOT });
    const r = await guard.safePay(NAME, '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'PIN_WRITE_FAILED' });
    expect(r.pin?.resolvedAddress).toBe(ALICE);
    expect(payer.allowlisted(ALICE_HOT)).toBe(false);
    expect(payer.payCalls).toHaveLength(1);
  });

  it('a confirmed transfer needs a re-pin, so it is refused and the new owner is not paid', async () => {
    const { guard, store, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    store.failWith = revoked;
    reader.update(NAME, { owner: BOB, resolvedAddress: BOB });
    const r = await guard.safePay(NAME, '5', { confirmTransfer: true });
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'PIN_WRITE_FAILED' });
    expect(payer.allowlisted(BOB)).toBe(false);
    expect(payer.payCalls).toHaveLength(1);
  });
});

describe('Guard: ENSIP-15 names', () => {
  it('a fullwidth look-alike of a pinned, re-registered name hits the same pin and is refused', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    take(reader);
    const r = await guard.safePay('ａlice.demo.eth', '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
    expect(r.pin?.owner).toBe(ALICE);
    expect(reader.reads).toEqual([NAME, NAME]);
    expect(payer.allowlisted(BOB)).toBe(false);
  });

  it('refuses when the reader returns a snapshot for a different name', async () => {
    const payer = new FakePayer();
    const guard = new Guard({
      reader: { read: async () => snapshot({ name: 'bob.demo.eth', owner: BOB, resolvedAddress: BOB }) },
      store: new InMemoryPinStore(),
      payer,
      clock: () => NOW,
    });
    const r = await guard.safePay(NAME, '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
    expect(r.reason).toBe('Asked for alice.demo.eth but the name reader returned "bob.demo.eth", so it cannot be checked');
    expect(payer.calls).toEqual([]);
  });

  it('refuses when the store returns a pin for a different name', async () => {
    const payer = new FakePayer({ allowlist: [ALICE] });
    const guard = new Guard({
      reader: new FakeNameReader([snapshot()]),
      store: { get: async () => pinOf({ name: 'bob.demo.eth' }), put: async () => ({}) },
      payer,
      clock: () => NOW,
    });
    const r = await guard.safePay(NAME, '5');
    expect(r.decision).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
    expect(payer.calls).toEqual([]);
  });
});

describe('Guard: transfer (warn)', () => {
  it('without confirmTransfer: warns, does not pay, allowlist or re-pin', async () => {
    const { guard, reader, payer, store } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { owner: BOB, resolvedAddress: BOB });
    const r = await guard.safePay(NAME, '5');

    expect(r.verdict).toBe('warn');
    expect(r.decision.kind).toBe('warn');
    expect(r.reason).toContain('transferred to a new owner');
    expect(r.governance).toBeUndefined();
    expect(r.payment).toBeUndefined();
    expect(payer.calls).toHaveLength(2);
    expect(store.writes).toHaveLength(1);
  });

  it('with confirmTransfer: re-pins to the new owner, allowlists and pays', async () => {
    const { guard, reader, payer, store } = setup();
    await guard.safePay(NAME, '5');
    reader.update(NAME, { owner: BOB, resolvedAddress: BOB });
    const r = await guard.safePay(NAME, '5', { confirmTransfer: true });

    expect(r.verdict).toBe('paid');
    expect(r.pin).toMatchObject({ owner: BOB, resolvedAddress: BOB, version: 1n });
    expect(await store.get(NAME)).toEqual(r.pin);
    expect(payer.allowCalls.map((c) => c.to)).toEqual([ALICE, BOB]);
    expect(r.payment?.to).toBe(BOB);

    // Next payment is a plain pay against the new pin.
    expect((await guard.safePay(NAME, '5')).decision.kind).toBe('pay');
  });

  it('confirmTransfer does not unlock a re-registered name', async () => {
    const { guard, reader, payer } = setup();
    await guard.safePay(NAME, '5');
    take(reader);
    const r = await guard.safePay(NAME, '5', { confirmTransfer: true });
    expect(r.verdict).toBe('refused');
    expect(payer.allowlisted(BOB)).toBe(false);
  });
});
