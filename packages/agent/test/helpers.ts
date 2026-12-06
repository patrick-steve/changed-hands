import { FakeNameReader, FakePayer, Guard, InMemoryPinStore } from '@changed-hands/core';
import type { Hex, SafePayOptions } from '@changed-hands/core';

export const NOW = 1_765_000_000;
export const NAME = 'alice-7k2q.demo.eth';
export const ALICE = '0xa11ce00000000000000000000000000000000001' as Hex;
export const BOB = '0xb0b0000000000000000000000000000000000003' as Hex;

/** A real Guard over core's fakes. safePay is spied so tests can see the exact arguments. */
export function setup() {
  const reader = new FakeNameReader([
    { name: NAME, owner: ALICE, resolvedAddress: ALICE, version: 1n, expiresAt: NOW + 3600, source: 'v2', readAt: NOW },
  ]);
  const store = new InMemoryPinStore();
  const payer = new FakePayer();
  const guard = new Guard({ reader, store, payer, clock: () => NOW });

  const safePayCalls: unknown[][] = [];
  const realSafePay = guard.safePay.bind(guard);
  guard.safePay = (name: string, amount: string, opts?: SafePayOptions) => {
    safePayCalls.push([name, amount, opts]);
    return realSafePay(name, amount, opts);
  };

  /** Bob re-registers the name: the version ticks 1 to 2. */
  const takeName = () => reader.update(NAME, { owner: BOB, resolvedAddress: BOB, version: 2n });
  return { guard, reader, store, payer, safePayCalls, takeName };
}
