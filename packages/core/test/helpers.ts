import type { Hex, NameSnapshot, Pin } from '../src/types';

export const NOW = 1_765_000_000;
export const NAME = 'alice.demo.eth';

export const ALICE = '0xa11ce00000000000000000000000000000000001' as Hex;
export const ALICE_HOT = '0xa11ce00000000000000000000000000000000002' as Hex;
export const BOB = '0xb0b0000000000000000000000000000000000003' as Hex;
export const MALLORY = '0x3a110e0000000000000000000000000000000004' as Hex;

export function snapshot(overrides: Partial<NameSnapshot> = {}): NameSnapshot {
  return {
    name: NAME,
    owner: ALICE,
    resolvedAddress: ALICE,
    version: 1n,
    expiresAt: NOW + 3600,
    source: 'v2',
    readAt: NOW,
    ...overrides,
  };
}

export function pinOf(overrides: Partial<Pin> = {}): Pin {
  return {
    name: NAME,
    owner: ALICE,
    resolvedAddress: ALICE,
    version: 1n,
    pinnedAt: NOW - 600,
    ...overrides,
  };
}
