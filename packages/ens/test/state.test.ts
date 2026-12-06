import { describe, expect, it } from 'vitest';
import { keccak256, toHex } from 'viem';
import {
  RegistryStatus,
  UnsupportedNameError,
  foldVersions,
  labelId,
  snapshotFromState,
  splitEthName,
  versionFromResource,
  type RegistryState,
} from '../src/state';

const A = '0x000000000000000000000000000000000000000A' as const;
const ZERO = '0x0000000000000000000000000000000000000000' as const;
const lh = labelId('alice');

/** LibLabel.withVersion(id, v) = id ^ uint32(id) ^ v */
const withVersion = (id: bigint, v: bigint) => id ^ (id & 0xffffffffn) ^ v;

function state(over: Partial<RegistryState> = {}): RegistryState {
  return {
    status: RegistryStatus.REGISTERED,
    expiry: 2_000_000_000n,
    latestOwner: A,
    tokenId: withVersion(lh, 7n),
    resource: withVersion(lh, 0n),
    ...over,
  };
}

describe('versionFromResource', () => {
  it('takes the low 32 bits', () => {
    expect(versionFromResource(withVersion(lh, 0n))).toBe(0n);
    expect(versionFromResource(withVersion(lh, 1n))).toBe(1n);
    expect(versionFromResource(withVersion(lh, 0xffffffffn))).toBe(0xffffffffn);
  });

  it('matches the resources the spike observed for alice (0 then 1, 3 after unregister, 2)', () => {
    // sim.mjs: register → ..._00000000, flip → ..._00000001, unregister → ..._00000003, re-register → ..._00000002
    for (const v of [0n, 1n, 3n, 2n]) expect(versionFromResource(withVersion(lh, v))).toBe(v);
  });

  it('ignores the high bits of the label hash', () => {
    expect(versionFromResource(2n ** 255n + 5n)).toBe(5n);
  });
});

describe('labelId', () => {
  it('is keccak256 of the label bytes, as a uint256', () => {
    expect(labelId('alice')).toBe(BigInt(keccak256(toHex('alice'))));
  });
});

describe('splitEthName', () => {
  it('splits leaf first and normalises', () => {
    expect(splitEthName('Alice-7K2Q.Demo.ETH')).toEqual(['alice-7k2q', 'demo', 'eth']);
    expect(splitEthName(' foo.eth ')).toEqual(['foo', 'eth']);
  });

  it('rejects non-.eth and bare TLDs', () => {
    expect(() => splitEthName('eth')).toThrow(UnsupportedNameError);
    expect(() => splitEthName('foo.com')).toThrow(UnsupportedNameError);
    expect(() => splitEthName('foo..eth')).toThrow(UnsupportedNameError);
  });
});

describe('snapshotFromState', () => {
  const base = { name: 'alice.demo.eth', resolvedAddress: A, readAt: 123 } as const;

  it('REGISTERED: owner from the registry, version from the resource, expiry in seconds', () => {
    const s = snapshotFromState({ ...base, state: state({ resource: withVersion(lh, 1n) }) });
    expect(s).toEqual({
      name: 'alice.demo.eth',
      owner: A,
      resolvedAddress: A,
      version: 1n,
      expiresAt: 2_000_000_000,
      source: 'v2',
      readAt: 123,
    });
  });

  it('pins the resource, not the token id (role changes regenerate tokenId only)', () => {
    const s = snapshotFromState({ ...base, state: state({ tokenId: withVersion(lh, 9n) }) });
    expect(s.version).toBe(0n);
  });

  it('AVAILABLE (expired): owner null even though latestOwner is still set, next-scope version ignored', () => {
    const s = snapshotFromState({
      ...base,
      state: state({ status: RegistryStatus.AVAILABLE, expiry: 100n, resource: withVersion(lh, 1n) }),
    });
    expect(s.owner).toBeNull();
    expect(s.version).toBe(0n);
    expect(s.expiresAt).toBe(100);
  });

  it('RESERVED: no owner', () => {
    const s = snapshotFromState({ ...base, state: state({ status: RegistryStatus.RESERVED, latestOwner: ZERO }) });
    expect(s.owner).toBeNull();
  });

  it('never takes the owner from the resolver', () => {
    const s = snapshotFromState({ ...base, state: state({ status: RegistryStatus.AVAILABLE }) });
    expect(s.owner).toBeNull();
    expect(s.resolvedAddress).toBe(A);
  });

  it('unreachable registry (parent unregistered) → unregistered snapshot', () => {
    const s = snapshotFromState({ ...base, state: null });
    expect(s.owner).toBeNull();
    expect(s.version).toBe(0n);
    expect(s.expiresAt).toBe(0);
  });

  it('a zero resolved address becomes null', () => {
    expect(snapshotFromState({ ...base, resolvedAddress: ZERO, state: state() }).resolvedAddress).toBeNull();
  });
});

describe('foldVersions', () => {
  it('a 2LD (no ancestors) is just its own counter', () => {
    expect(foldVersions(3n, [])).toBe(3n);
  });

  it('puts each ancestor 32 bits further up, keeping the leaf in the low 32 bits', () => {
    const v = foldVersions(1n, [2n, 3n]);
    expect(v).toBe(1n | (2n << 32n) | (3n << 64n));
    expect(versionFromResource(v)).toBe(1n);
  });

  it('only uses the low 32 bits of each input', () => {
    expect(foldVersions(2n ** 40n + 1n, [2n ** 33n + 2n])).toBe(1n | (2n << 32n));
  });
});

describe('snapshotFromState with ancestors (review B1)', () => {
  const base = { name: 'alice.demo.eth', resolvedAddress: A, readAt: 123 } as const;
  const parent = (over: Partial<RegistryState> = {}) =>
    state({ resource: withVersion(labelId('demo'), 0n), ...over });

  it('folds the parent version into the subname version', () => {
    const s = snapshotFromState({ ...base, state: state(), ancestors: [parent({ resource: withVersion(lh, 1n) })] });
    expect(s.owner).toBe(A);
    expect(s.version).toBe(1n << 32n);
  });

  it('a parent that is not REGISTERED leaves the subname without an owner', () => {
    for (const status of [RegistryStatus.AVAILABLE, RegistryStatus.RESERVED]) {
      const s = snapshotFromState({ ...base, state: state(), ancestors: [parent({ status })] });
      expect(s.owner).toBeNull();
      expect(s.version).toBe(0n);
    }
  });

  it('the effective expiry is the earliest in the chain', () => {
    const s = snapshotFromState({ ...base, state: state(), ancestors: [parent({ expiry: 1_500_000_000n })] });
    expect(s.expiresAt).toBe(1_500_000_000);
  });
});
