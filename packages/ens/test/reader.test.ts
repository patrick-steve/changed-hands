// Offline: the reader's registry walk and error handling against a fake client.
import { describe, expect, it } from 'vitest';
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

  it('subname: walks ETHRegistry.getSubregistry(parent) then reads the leaf there', async () => {
    const client = fakeClient((c) => {
      if (c.functionName === 'resolve') return resolveOk();
      if (c.functionName === 'getSubregistry') return DEMO_REG;
      if (c.functionName === 'getState') return registered(1n);
      throw new Error(`unexpected ${c.functionName}`);
    });
    const s = await createNameReader({ client, addresses: SEPOLIA }).read('alice.demo.eth');
    expect(s.version).toBe(1n);
    const sub = client.calls.find((c) => c.functionName === 'getSubregistry')!;
    expect(sub).toMatchObject({ address: SEPOLIA.ethRegistry, args: ['demo'] });
    expect(client.calls.find((c) => c.functionName === 'getState')!.address).toBe(DEMO_REG);
  });

  it('registryFor short-circuits the walk', async () => {
    const client = fakeClient((c) => {
      if (c.functionName === 'resolve') return resolveOk();
      if (c.functionName === 'getState') return registered(0n);
      throw new Error(`unexpected ${c.functionName}`);
    });
    const reader = createNameReader({
      client,
      addresses: SEPOLIA,
      registryFor: (parent) => (parent === 'demo.eth' ? DEMO_REG : undefined),
    });
    await reader.read('alice.demo.eth');
    expect(client.calls.find((c) => c.functionName === 'getState')!.address).toBe(DEMO_REG);
  });

  it('parent unregistered (getSubregistry = 0): unregistered snapshot, no getState', async () => {
    const client = fakeClient((c) => {
      if (c.functionName === 'resolve') return revert();
      if (c.functionName === 'getSubregistry') return ZERO;
      throw new Error(`unexpected ${c.functionName}`);
    });
    const s = await createNameReader({ client, addresses: SEPOLIA }).read('alice.demo.eth');
    expect(s).toMatchObject({ owner: null, resolvedAddress: null, version: 0n, expiresAt: 0, source: 'v2' });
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
