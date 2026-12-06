// Fork test: the full demo story on real Sepolia bytecode.
// setupDemoParent (exactly what scripts/setup-sepolia.ts runs) → register alice
// → version 0 → take → version 1, owner = burner, resolves to the burner.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getAddress, keccak256, toHex, zeroAddress, type Address } from 'viem';
import { SEPOLIA } from '../../src/addresses';
import { demoRegistry, type DemoRegistry } from '../../src/demo-registry';
import { createNameReader } from '../../src/reader';
import { setupDemoParent, type DemoDeployment } from '../../src/setup';
import { FORK, startFork, type Fork } from './hardhat';

const DEPLOYER: Address = getAddress('0x00000000000000000000000000000000de910ae1');
const RELAYER: Address = getAddress('0x000000000000000000000000000000000000ae1a');
const ALICE: Address = getAddress('0x000000000000000000000000000000000000a11c');
const BURNER: Address = getAddress('0x000000000000000000000000000000000000b04e');

describe.skipIf(!FORK)('demo registry on a Sepolia fork', () => {
  let fork: Fork;
  let deployment: DemoDeployment;
  let demo: DemoRegistry;
  let reader: ReturnType<typeof createNameReader>;
  const parentLabel = `chtest-${Date.now().toString(36)}`;
  const firstRun: string[] = [];

  const runSetup = async (log: string[], previous?: DemoDeployment) =>
    setupDemoParent(
      { publicClient: fork.publicClient, walletClient: await fork.walletFor(DEPLOYER), addresses: SEPOLIA },
      {
        parentLabel,
        relayer: RELAYER,
        secretSeed: keccak256(toHex('fork-test-seed')),
        wait: fork.warp,
        log: (l) => {
          log.push(l);
          if (process.env.FORK_VERBOSE) console.log(new Date().toISOString().slice(11, 19), l);
        },
        previous,
      },
    );

  beforeAll(async () => {
    fork = await startFork();
    deployment = await runSetup(firstRun);
    demo = demoRegistry({
      publicClient: fork.publicClient,
      walletClient: await fork.walletFor(RELAYER),
      addresses: SEPOLIA,
      registry: deployment.userRegistry,
      parent: deployment.parent,
      resolver: deployment.permissionedResolver,
    });
    reader = createNameReader({ client: fork.publicClient, addresses: SEPOLIA });
  });
  afterAll(async () => fork?.stop());

  it('setup registers the parent with its own UserRegistry and resolver', async () => {
    expect(firstRun.filter((l) => l.startsWith('[done]')).length).toBeGreaterThanOrEqual(6);
    expect(deployment.txs.register).toMatch(/^0x[0-9a-f]{64}$/);
    const parent = await reader.read(deployment.parent);
    expect(parent.owner).toBe(DEPLOYER);
    expect(parent.version).toBe(0n);
    expect((await reader.locate(`x.${deployment.parent}`)).registry).toBe(deployment.userRegistry);
  });

  it('setup is idempotent: a second run skips every step', async () => {
    const second: string[] = [];
    const again = await runSetup(second, deployment);
    expect(second.filter((l) => l.startsWith('[done]'))).toEqual([]);
    expect(again.userRegistry).toBe(deployment.userRegistry);
    expect(again.permissionedResolver).toBe(deployment.permissionedResolver);
    expect(again.txs).toEqual(deployment.txs);
  });

  it('register alice → version 0; take → version 1, owner = burner, resolves to the burner', async () => {
    const name = `alice.${deployment.parent}`;
    const reg = await demo.registerLabel('alice', ALICE, { ttlSec: 3600, addr: ALICE });
    expect(reg.txHashes).toHaveLength(2);
    const before = await reader.read(name);
    expect(before).toMatchObject({ name, owner: ALICE, resolvedAddress: ALICE, version: 0n, source: 'v2' });

    const taken = await demo.take('alice', BURNER);
    expect(taken.unregistered).toBe(true);
    expect(taken.txHashes).toHaveLength(3); // unregister, register, setAddress
    const after = await reader.read(name);
    expect(after).toMatchObject({ name, owner: BURNER, resolvedAddress: BURNER, version: 1n });
  });

  it('a 120 s name expires (owner null) and re-registering it bumps the version', async () => {
    const name = `bob.${deployment.parent}`;
    await demo.registerLabel('bob', ALICE, { ttlSec: 120, addr: ALICE });
    await fork.warp(200);
    const expired = await reader.read(name);
    expect(expired.owner).toBeNull();
    expect(expired.expiresAt).toBeGreaterThan(0);

    await demo.registerLabel('bob', BURNER, { ttlSec: 3600, addr: BURNER });
    expect(await reader.read(name)).toMatchObject({ owner: BURNER, resolvedAddress: BURNER, version: 1n });
  });

  it('spike surprise 3: a flip without its own resolver keeps resolving to the OLD owner; the registry does not', async () => {
    const name = `carol.${deployment.parent}`;
    await demo.registerLabel('carol', ALICE, { ttlSec: 3600, addr: ALICE });
    await demo.unregister('carol');
    await demo.registerLabel('carol', BURNER, { ttlSec: 3600, resolver: zeroAddress });
    const s = await reader.read(name);
    expect(s.owner).toBe(BURNER); // registry: the new owner, version 1
    expect(s.version).toBe(1n);
    expect(s.resolvedAddress).toBe(ALICE); // wildcard fallback to the parent's resolver: stale
  });
});
