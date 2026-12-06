// Fork test: the full demo story on real Sepolia bytecode.
// setupDemoParent (exactly what scripts/setup-sepolia.ts runs) → register alice
// → version 0 → take → version 1, owner = burner, resolves to the burner.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decide } from '@changed-hands/core';
import { getAddress, keccak256, toHex, zeroAddress, type Address } from 'viem';
import { SEPOLIA } from '../../src/addresses';
import { demoRegistry, type DemoRegistry } from '../../src/demo-registry';
import { createNameReader } from '../../src/reader';
import { hasPinRole } from '../../src/pin-role';
import { EnsPinStore } from '../../src/pin-store';
import { setupDemoParent, type DemoDeployment } from '../../src/setup';
import { FORK, startFork, type Fork } from './hardhat';

const DEPLOYER: Address = getAddress('0x00000000000000000000000000000000de910ae1');
const RELAYER: Address = getAddress('0x000000000000000000000000000000000000ae1a');
const AGENT: Address = getAddress('0x00000000000000000000000000000000000a6e17');
const ALICE: Address = getAddress('0x000000000000000000000000000000000000a11c');
const BURNER: Address = getAddress('0x000000000000000000000000000000000000b04e');
const MALLORY: Address = getAddress('0x0000000000000000000000000000000000ba0bad');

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
        agent: AGENT,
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

  it('setup delegates the pins key: the agent pins alice under the parent, the guard reads it back', async () => {
    expect(deployment.pins).toEqual({ recordName: deployment.parent, key: 'changedhands.pins' });
    expect(await hasPinRole(fork.publicClient, { resolver: deployment.permissionedResolver, agent: AGENT })).toBe(true);
    const store = new EnsPinStore({
      publicClient: fork.publicClient,
      walletClient: await fork.walletFor(AGENT),
      resolver: deployment.permissionedResolver,
      recordName: deployment.pins!.recordName,
    });
    const now = await reader.read(`alice.${deployment.parent}`);
    await store.put({ name: now.name, owner: now.owner!, resolvedAddress: now.resolvedAddress!, version: now.version, pinnedAt: now.readAt });
    expect(await store.get(now.name)).toMatchObject({ owner: BURNER, version: 1n });
  });

  // Runs last: it lets the parent lapse, which ends every other story above.
  it('review B1: the parent lapses and Mallory re-registers it, recreating dave for the old owner → refused', async () => {
    const name = `dave.${deployment.parent}`;
    // Worst case: dave stays live in the OLD registry for a year.
    await demo.registerLabel('dave', ALICE, { ttlSec: 365 * 86_400, addr: ALICE });
    const first = await reader.read(name);
    const pin = { ...first, owner: first.owner!, resolvedAddress: first.resolvedAddress!, pinnedAt: first.readAt };
    expect(decide(pin, first, first.readAt)).toMatchObject({ kind: 'pay' });

    // Past the parent's expiry and the registrar's 28-day grace period.
    const now = Number((await fork.publicClient.getBlock()).timestamp);
    await fork.warp(deployment.parentExpiresAt - now + 29 * 86_400);
    expect((await reader.read(name)).owner).toBeNull();

    // Mallory registers the same parent with her own UserRegistry and recreates
    // dave for ALICE, with the address pointing at herself.
    const mallory = await setupDemoParent(
      { publicClient: fork.publicClient, walletClient: await fork.walletFor(MALLORY), addresses: SEPOLIA },
      { parentLabel, secretSeed: keccak256(toHex('mallory-seed')), wait: fork.warp },
    );
    expect(mallory.userRegistry).not.toBe(deployment.userRegistry);
    const malloryDemo = demoRegistry({
      publicClient: fork.publicClient,
      walletClient: await fork.walletFor(MALLORY),
      addresses: SEPOLIA,
      registry: mallory.userRegistry,
      parent: mallory.parent,
      resolver: mallory.permissionedResolver,
    });
    await malloryDemo.registerLabel('dave', ALICE, { ttlSec: 3600, addr: MALLORY });

    const nowSec = Number((await fork.publicClient.getBlock()).timestamp);
    const after = await reader.read(name);
    // The leaf alone looks exactly like the pin: same owner, same leaf counter.
    expect(after.owner).toBe(ALICE);
    expect(after.resolvedAddress).toBe(MALLORY);
    expect(after.version & 0xffffffffn).toBe(first.version);
    // But the parent's re-registration is folded in, so the guard refuses.
    expect(after.version).not.toBe(first.version);
    expect(decide(pin, after, nowSec)).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });

    // Same through a registryFor shortcut still pointing at the OLD registry.
    const stale = createNameReader({
      client: fork.publicClient,
      addresses: SEPOLIA,
      registryFor: (p) => (p === deployment.parent ? deployment.userRegistry : undefined),
    });
    const viaStale = await stale.read(name);
    expect(viaStale.owner).toBe(ALICE);
    expect(decide(pin, viaStale, nowSec)).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
  });
});
