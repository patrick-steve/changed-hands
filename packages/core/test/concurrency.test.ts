import { describe, expect, it } from 'vitest';
import { FakeNameReader, FakePayer, InMemoryPinStore } from '../src/fakes';
import { Guard } from '../src/guard';
import type { Hex, Payer } from '../src/types';
import { MALLORY, NAME, NOW, snapshot } from './helpers';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** FakePayer whose pay() takes `ms` to land, deciding the outcome only when it lands (like a mined tx). */
function slowPayer(fake: FakePayer, ms: number): Payer {
  return {
    pay: async (to: Hex, amount: string) => {
      await sleep(ms);
      return fake.pay(to, amount);
    },
    allow: (to: Hex) => fake.allow(to),
    isAllowed: (to: Hex) => fake.isAllowed(to),
  };
}

describe('Guard: concurrent safePay calls', () => {
  it('TOCTOU race: a parallel payment to the dropcatcher\'s other name cannot turn the refusal attempt into a payment', async () => {
    const reader = new FakeNameReader([snapshot()]);
    const fake = new FakePayer();
    const guard = new Guard({ reader, store: new InMemoryPinStore(), payer: slowPayer(fake, 20), clock: () => NOW });

    // alice is pinned and paid once, then Mallory dropcatches it.
    await guard.safePay(NAME, '5');
    reader.update(NAME, { owner: MALLORY, resolvedAddress: MALLORY, version: 2n });
    // Mallory also owns a fresh name that has never been paid.
    reader.set(snapshot({ name: 'mal.demo.eth', owner: MALLORY, resolvedAddress: MALLORY }));

    // A prompt-injected parallel tool call: both payments at once.
    const [alice, mal] = await Promise.allSettled([guard.safePay(NAME, '1000'), guard.safePay('mal.demo.eth', '1')]);

    const paidToMallory = fake.payCalls.filter((c) => c.to === MALLORY && c.outcome.status === 'allowed').map((c) => c.amount);
    expect(paidToMallory).toEqual(['1']); // at most the legitimate '1', never the '1000'

    expect(alice.status).toBe('fulfilled'); // no GuardInvariantError: the account rejected it
    if (alice.status === 'fulfilled') {
      expect(alice.value.verdict).toBe('refused');
      expect(alice.value.decision).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
      expect(alice.value.governance?.status).toBe('rejected');
    }
    expect(mal.status).toBe('fulfilled');
    if (mal.status === 'fulfilled') expect(mal.value.verdict).toBe('paid');
  });

  it('runs calls one at a time, in call order', async () => {
    const reader = new FakeNameReader([snapshot(), snapshot({ name: 'bob.demo.eth' })]);
    const fake = new FakePayer();
    let inFlight = 0;
    let maxInFlight = 0;
    const payer: Payer = {
      pay: async (to, amount) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await sleep(5);
        inFlight--;
        return fake.pay(to, amount);
      },
      allow: (to) => fake.allow(to),
      isAllowed: (to) => fake.isAllowed(to),
    };
    const guard = new Guard({ reader, store: new InMemoryPinStore(), payer, clock: () => NOW });
    await Promise.all([guard.safePay(NAME, '1'), guard.safePay('bob.demo.eth', '2'), guard.safePay(NAME, '3')]);
    expect(maxInFlight).toBe(1);
    expect(fake.payCalls.map((c) => c.amount)).toEqual(['1', '2', '3']);
  });

  it('a call that throws does not block the calls queued behind it', async () => {
    const fakeReader = new FakeNameReader([snapshot()]);
    let reads = 0;
    const reader = {
      read: async (name: string) => {
        if (reads++ === 0) throw new Error('RPC timeout'); // only the first read fails
        return fakeReader.read(name);
      },
    };
    const guard = new Guard({ reader, store: new InMemoryPinStore(), payer: new FakePayer(), clock: () => NOW });
    const [first, second, third] = await Promise.allSettled([
      guard.safePay(NAME, '5'),
      guard.safePay(NAME, '6'),
      guard.safePay(NAME, '7'),
    ]);
    expect(first).toMatchObject({ status: 'rejected', reason: { message: 'RPC timeout' } });
    expect(second).toMatchObject({ status: 'fulfilled', value: { verdict: 'paid' } });
    expect(third).toMatchObject({ status: 'fulfilled', value: { verdict: 'paid' } });
  });
});
