// Offline: the reader's registry walk and error handling against a fake client.
import { describe, expect, it } from 'vitest';
import { decide } from '@changed-hands/core';
import { ContractFunctionRevertedError, encodeFunctionResult, type Abi } from 'viem';
import { addrResolverAbi, universalResolverAbi } from '../src/abis';
import { SEPOLIA } from '../src/addresses';
import { createNameReader, type EnsReadClient } from '../src/reader';
import { RegistryStatus, labelId, type RegistryState } from '../src/state';

const OWNER = '0x00000000000000000000000000000000000000a1' as const;
const ADDR = '0x00000000000000000000000000000000000000b2' as const;
const DEMO_REG = '0x000000000000000000000000000000000000d3e0' as const;
const ZERO = '0x0000000000000000000000000000000000000000' as const;

interface Call {
  address: string;
  functionName: string;
  args: readonly unknown[];
}

function fakeClient(handler: (c: Call) => unknown): EnsReadClient & { calls: Call[] } {
  const calls: Call[] = [];
  const readContract = async (p: { address: string; functionName: string; args?: readonly unknown[] }) => {
    const c = { address: p.address, functionName: p.functionName, args: p.args ?? [] };
    calls.push(c);
    return handler(c);
  };
  return { calls, chain: undefined, readContract: readContract as unknown as EnsReadClient['readContract'] };
}

const registered = (version: bigint): RegistryState => ({
  status: RegistryStatus.REGISTERED,
  expiry: 2_000_000_000n,
  latestOwner: OWNER,
  tokenId: labelId('alice'),
  resource: (labelId('alice') & ~0xffffffffn) | version,
});

const resolveOk = () => [
  encodeFunctionResult({ abi: addrResolverAbi, functionName: 'addr', result: ADDR }),
  ZERO,
];

const revert = () => {
  throw new ContractFunctionRevertedError({ abi: universalResolverAbi as Abi, functionName: 'resolve' });
};

const MALLORY = '0x00000000000000000000000000000000000000ee' as const;

/** A REGISTERED state for `label` at EAC `version`. */
const st = (label: string, version: bigint, owner: `0x${string}` = OWNER): RegistryState => ({
  status: RegistryStatus.REGISTERED,
  expiry: 2_000_000_000n,
  latestOwner: owner,
  tokenId: labelId(label),
  resource: (labelId(label) & ~0xffffffffn) | version,
});

type World = Record<string, Record<string, { state: RegistryState; sub?: `0x${string}` }>>;

/** A fake chain of registries: registry address -> label -> { state, subregistry }. */
function world(w: World, resolve: () => unknown = resolveOk) {
  const entry = (c: Call) => {
    const byLabel = w[c.address] ?? {};
    const key = c.functionName === 'getSubregistry' ? (c.args[0] as string) : null;
    if (key !== null) return byLabel[key];
    return Object.entries(byLabel).find(([label]) => labelId(label) === c.args[0])?.[1];
  };
  return fakeClient((c) => {
    if (c.functionName === 'resolve') return resolve();
    const e = entry(c);
    if (c.functionName === 'getSubregistry') return e?.sub ?? ZERO;
    if (c.functionName === 'getState') {
      if (!e) throw new Error(`no state for ${String(c.args[0])} in ${c.address}`);
      return e.state;
    }
    throw new Error(`unexpected ${c.functionName}`);
  });
}

describe('createNameReader', () => {
  it('2LD: reads getState on the ETHRegistry, no subregistry walk', async () => {
    const client = fakeClient((c) => {
      if (c.functionName === 'resolve') return resolveOk();
      if (c.functionName === 'getState') return registered(0n);
      throw new Error(`unexpected ${c.functionName}`);
    });
    const reader = createNameReader({ client, addresses: SEPOLIA, clock: () => 42 });
    const s = await reader.read('Foo.eth');
    expect(s).toMatchObject({ name: 'foo.eth', owner: OWNER, resolvedAddress: ADDR, version: 0n, readAt: 42 });
    const gs = client.calls.find((c) => c.functionName === 'getState')!;
    expect(gs.address).toBe(SEPOLIA.ethRegistry);
    expect(gs.args[0]).toBe(labelId('foo'));
    expect(client.calls.some((c) => c.functionName === 'getSubregistry')).toBe(false);
  });

  it('subname: reads the parent state, walks getSubregistry(parent), then reads the leaf there', async () => {
    const client = world({
      [SEPOLIA.ethRegistry]: { demo: { state: st('demo', 0n), sub: DEMO_REG } },
      [DEMO_REG]: { alice: { state: st('alice', 1n) } },
    });
    const s = await createNameReader({ client, addresses: SEPOLIA }).read('alice.demo.eth');
    expect(s).toMatchObject({ owner: OWNER, version: 1n });
    const states = client.calls.filter((c) => c.functionName === 'getState');
    expect(states.map((c) => [c.address, c.args[0]])).toEqual([
      [SEPOLIA.ethRegistry, labelId('demo')],
      [DEMO_REG, labelId('alice')],
    ]);
    const sub = client.calls.find((c) => c.functionName === 'getSubregistry')!;
    expect(sub).toMatchObject({ address: SEPOLIA.ethRegistry, args: ['demo'] });
  });

  it('registryFor skips the getSubregistry lookup but still checks the parent', async () => {
    const client = world({
      [SEPOLIA.ethRegistry]: { demo: { state: st('demo', 0n) } },
      [DEMO_REG]: { alice: { state: st('alice', 0n) } },
    });
    const reader = createNameReader({
      client,
      addresses: SEPOLIA,
      registryFor: (parent) => (parent === 'demo.eth' ? DEMO_REG : undefined),
    });
    expect((await reader.read('alice.demo.eth')).owner).toBe(OWNER);
    expect(client.calls.some((c) => c.functionName === 'getSubregistry')).toBe(false);
    expect(client.calls.filter((c) => c.functionName === 'getState').map((c) => c.address)).toEqual([
      SEPOLIA.ethRegistry,
      DEMO_REG,
    ]);
  });

  it('parent registered without a subregistry (getSubregistry = 0): unregistered snapshot', async () => {
    const client = world({ [SEPOLIA.ethRegistry]: { demo: { state: st('demo', 0n), sub: ZERO } } }, revert);
    const s = await createNameReader({ client, addresses: SEPOLIA }).read('alice.demo.eth');
    expect(s).toMatchObject({ owner: null, resolvedAddress: null, version: 0n, expiresAt: 0, source: 'v2' });
  });

  it('parent lapsed (not REGISTERED): the subname has no owner, and its leaf is never read', async () => {
    const lapsed = { ...st('demo', 1n), status: RegistryStatus.AVAILABLE };
    const client = world({
      [SEPOLIA.ethRegistry]: { demo: { state: lapsed, sub: DEMO_REG } },
      [DEMO_REG]: { alice: { state: st('alice', 0n) } },
    });
    for (const registryFor of [undefined, (p: string) => (p === 'demo.eth' ? DEMO_REG : undefined)]) {
      const s = await createNameReader({ client, addresses: SEPOLIA, registryFor }).read('alice.demo.eth');
      expect(s.owner).toBeNull();
    }
    expect(client.calls.some((c) => c.functionName === 'getState' && c.address === DEMO_REG)).toBe(false);
  });

  // Review probe B1: demo.eth lapses, Mallory re-registers it with a NEW UserRegistry and
  // recreates `alice` for the old owner A, pointing the address at herself. The leaf alone
  // reads { owner A, version 0 }, exactly the pin, so the guard would pay Mallory.
  describe('parent re-registered by someone else (review B1)', () => {
    const MALLORY_REG = '0x000000000000000000000000000000000000ba0d' as const;
    const pin = {
      name: 'alice.demo.eth',
      owner: OWNER,
      resolvedAddress: ADDR,
      version: 0n,
      pinnedAt: 1,
    };
    const before = world({
      [SEPOLIA.ethRegistry]: { demo: { state: st('demo', 0n), sub: DEMO_REG } },
      [DEMO_REG]: { alice: { state: st('alice', 0n) } },
    });
    // Re-registering demo after it lapsed bumps its EAC version to 1; Mallory's registry is fresh.
    const after = world({
      [SEPOLIA.ethRegistry]: { demo: { state: st('demo', 1n, MALLORY), sub: MALLORY_REG } },
      // Worst case: the old registry still says alice is A's at version 0 and unexpired.
      [DEMO_REG]: { alice: { state: st('alice', 0n) } },
      [MALLORY_REG]: { alice: { state: st('alice', 0n) } },
    });

    it('the first read matches the pin', async () => {
      const s = await createNameReader({ client: before, addresses: SEPOLIA }).read('alice.demo.eth');
      expect(decide(pin, s, 100).kind).toBe('pay');
    });

    it('walking on-chain: same leaf owner and counter, but the version changes and the guard refuses', async () => {
      const s = await createNameReader({ client: after, addresses: SEPOLIA }).read('alice.demo.eth');
      expect(s.owner).toBe(OWNER);
      expect(s.version).toBe(1n << 32n);
      expect(s.version & 0xffffffffn).toBe(0n); // low 32 bits stay the leaf counter
      expect(decide(pin, s, 100)).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
    });

    it('through a registryFor shortcut, even one still pointing at the OLD registry', async () => {
      for (const reg of [MALLORY_REG, DEMO_REG]) {
        const reader = createNameReader({ client: after, addresses: SEPOLIA, registryFor: (p: string) => (p === 'demo.eth' ? reg : undefined) });
        const s = await reader.read('alice.demo.eth');
        expect(s.version).toBe(1n << 32n);
        expect(decide(pin, s, 100)).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
      }
    });
  });

  it('folds every ancestor: a grandparent re-registration changes a 4LD', async () => {
    const SUB_REG = '0x000000000000000000000000000000000000c0de' as const;
    const read = async (grandV: bigint) => {
      const client = world({
        [SEPOLIA.ethRegistry]: { demo: { state: st('demo', grandV), sub: DEMO_REG } },
        [DEMO_REG]: { team: { state: st('team', 2n), sub: SUB_REG } },
        [SUB_REG]: { alice: { state: st('alice', 3n) } },
      });
      return createNameReader({ client, addresses: SEPOLIA }).read('alice.team.demo.eth');
    };
    expect((await read(0n)).version).toBe(3n | (2n << 32n));
    expect((await read(5n)).version).toBe(3n | (2n << 32n) | (5n << 64n));
  });

  it('owner comes from the registry even when the resolver still answers', async () => {
    const client = fakeClient((c) => {
      if (c.functionName === 'resolve') return resolveOk();
      if (c.functionName === 'getState') return { ...registered(1n), status: RegistryStatus.AVAILABLE };
      throw new Error(`unexpected ${c.functionName}`);
    });
    const s = await createNameReader({ client, addresses: SEPOLIA }).read('foo.eth');
    expect(s.owner).toBeNull();
    expect(s.resolvedAddress).toBe(ADDR);
  });

  it('transport errors propagate (fail closed); reverts mean no address', async () => {
    const down = fakeClient(() => {
      throw new Error('fetch failed');
    });
    await expect(createNameReader({ client: down, addresses: SEPOLIA }).read('foo.eth')).rejects.toThrow('fetch failed');
  });

  it('picks addresses from client.chain when none are given', async () => {
    const client = fakeClient((c) => (c.functionName === 'resolve' ? resolveOk() : registered(0n)));
    const withChain = { ...client, chain: { id: 11155111 } } as unknown as EnsReadClient;
    await createNameReader({ client: withChain }).read('foo.eth');
    expect(client.calls.find((c) => c.functionName === 'resolve')!.address).toBe(SEPOLIA.universalResolver);
  });
});
