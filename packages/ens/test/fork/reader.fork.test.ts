// Fork test: read real Sepolia names through the NameReader.
// Expected values were read live from Sepolia at block 12280900; they are
// long-lived registrations (livery.eth expires in 2027), so any recent head works.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEPOLIA } from '../../src/addresses';
import { createNameReader } from '../../src/reader';
import { FORK, startFork, type Fork } from './hardhat';

describe.skipIf(!FORK)('NameReader on a Sepolia fork', () => {
  let fork: Fork;
  let reader: ReturnType<typeof createNameReader>;

  beforeAll(async () => {
    fork = await startFork();
    reader = createNameReader({ client: fork.publicClient, addresses: SEPOLIA });
  });
  afterAll(async () => fork?.stop());

  it('livery.eth: registered 2LD at version 0, owner from the ETHRegistry, no addr record', async () => {
    const s = await reader.read('livery.eth');
    expect(s).toMatchObject({
      name: 'livery.eth',
      owner: '0x9aD62e4DD5C179446f2B05aD811984d78F9b6E5f',
      version: 0n,
      expiresAt: 1828077288,
      resolvedAddress: null,
      source: 'v2',
    });
  });

  it('dukaan.eth: owner and resolved address differ, and the owner is the registry one', async () => {
    const s = await reader.read('DUKAAN.eth');
    expect(s.name).toBe('dukaan.eth');
    expect(s.owner).toBe('0xaD6D439424B9d3b73008793cc9Bb8CEd3A4d9813');
    expect(s.resolvedAddress).toBe('0x1F5B79baa1eBA1Bf2b115d15Fd8B18807BAA713C');
    expect(s.version).toBe(0n);
  });

  it('locates subnames of livery.eth in its UserRegistry via getSubregistry', async () => {
    const loc = await reader.locate('anything.livery.eth');
    expect(loc.registry).toBe('0x14Bb599EFAf6AaF77B64C2Ee80037D1be0626c33');
  });

  it('an unregistered 2LD and a subname under it have no owner', async () => {
    const label = 'changedhands-never-registered-7f3a9c';
    expect((await reader.read(`${label}.eth`)).owner).toBeNull();
    const sub = await reader.read(`alice.${label}.eth`);
    expect(sub).toMatchObject({ owner: null, resolvedAddress: null, version: 0n, expiresAt: 0 });
  });
});
