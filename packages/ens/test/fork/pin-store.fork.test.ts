// Fork test: pins as one EAC-delegated text record on the owner's
// PermissionedResolver (real Sepolia implementation 0x115e…2b2C).
// grant → the agent writes its pin; it cannot write another key; revoke → the
// agent's write throws PinWriteRevokedError.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BaseError, ContractFunctionRevertedError, type Address } from 'viem';
import { permissionedResolverAbi } from '../../src/abis';
import { SEPOLIA } from '../../src/addresses';
import type { Pin } from '@changed-hands/core';
import { deployPermissionedResolver, saltFor } from '../../src/demo-registry';
import { CorruptPinRecordError, PINS_KEY } from '../../src/pin-map';
import { grantPinRole, hasPinRole, revokePinRole } from '../../src/pin-role';
import { EnsPinStore, PinWriteRevokedError } from '../../src/pin-store';
import { dnsEncode, write, type EnsWalletClient } from '../../src/tx';
import { FORK, startFork, type Fork } from './hardhat';

const OWNER: Address = '0x0000000000000000000000000000000000000e1e';
const AGENT: Address = '0x00000000000000000000000000000000000a6e17';
const RECORD_NAME = 'owner-pins.changedhands-demo.eth';

const pin = (name: string, version: bigint): Pin => ({
  name,
  owner: '0x000000000000000000000000000000000000a11c',
  resolvedAddress: '0x000000000000000000000000000000000000a11c',
  version,
  pinnedAt: 1_765_000_000,
});

function revertName(e: unknown): string | undefined {
  if (!(e instanceof BaseError)) return undefined;
  const r = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  return r?.data?.errorName;
}

describe.skipIf(!FORK)('EnsPinStore on a Sepolia fork', () => {
  let fork: Fork;
  let ownerWallet: EnsWalletClient;
  let agentWallet: EnsWalletClient;
  let resolver: Address;
  let store: EnsPinStore;
  const ownerDeps = () => ({ publicClient: fork.publicClient, walletClient: ownerWallet, addresses: SEPOLIA });

  beforeAll(async () => {
    fork = await startFork();
    ownerWallet = await fork.walletFor(OWNER);
    agentWallet = await fork.walletFor(AGENT);
    const deployed = await deployPermissionedResolver(ownerDeps(), { salt: saltFor(`pins-test-${Date.now()}`) });
    resolver = deployed.address;
    store = new EnsPinStore({ publicClient: fork.publicClient, walletClient: agentWallet, resolver, recordName: RECORD_NAME });
  });
  afterAll(async () => fork?.stop());

  it('before any grant: no record (get → null) and the agent cannot write', async () => {
    expect(await store.get('alice.changedhands-demo.eth')).toBeNull();
    expect(await hasPinRole(fork.publicClient, { resolver, agent: AGENT })).toBe(false);
    await expect(store.put(pin('alice.changedhands-demo.eth', 0n))).rejects.toBeInstanceOf(PinWriteRevokedError);
  });

  it('grant → the agent writes its pin, read back as a Pin with a bigint version', async () => {
    const { txHash } = await grantPinRole(ownerDeps(), { resolver, agent: AGENT, recordName: RECORD_NAME });
    expect(txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(await hasPinRole(fork.publicClient, { resolver, agent: AGENT })).toBe(true);

    const put = await store.put(pin('Alice.ChangedHands-Demo.eth', 0n));
    expect(put.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(await store.get('alice.changedhands-demo.eth')).toEqual(pin('alice.changedhands-demo.eth', 0n));

    // Review S1: concurrent puts from two separate store instances over the same record
    // are serialised by the shared per-(resolver, record, key) queue, so neither
    // read-modify-write drops the other (each put also reads its pin back).
    const other = new EnsPinStore({
      publicClient: fork.publicClient,
      walletClient: agentWallet,
      resolver,
      recordName: RECORD_NAME,
    });
    await Promise.all([store.put(pin('bob.changedhands-demo.eth', 4n)), other.put(pin('dave.changedhands-demo.eth', 2n))]);
    const raw = JSON.parse(await store.readRecord());
    expect(Object.keys(raw).sort()).toEqual([
      'alice.changedhands-demo.eth',
      'bob.changedhands-demo.eth',
      'dave.changedhands-demo.eth',
    ]);
    expect(raw['bob.changedhands-demo.eth'].version).toBe('4');
  });

  it('the agent cannot write any other key (role is scoped to changedhands.pins)', async () => {
    const attempt = write(
      { publicClient: fork.publicClient, walletClient: agentWallet },
      {
        address: resolver,
        abi: permissionedResolverAbi,
        functionName: 'setText',
        args: [dnsEncode(RECORD_NAME), 'avatar', 'https://evil.example/x.png'],
      },
    );
    await expect(attempt).rejects.toSatisfy((e) => revertName(e) === 'EACUnauthorizedAccountRoles');
  });

  // Review B2: this used to read as "no pin" (so the guard would re-pin whoever owns the
  // name now) and the next put silently replaced the record, erasing every other pin.
  it('a corrupt record fails closed: get and put throw CorruptPinRecordError, the record is left alone', async () => {
    const setRecord = (text: string) =>
      write(ownerDeps(), {
        address: resolver,
        abi: permissionedResolverAbi,
        functionName: 'setText',
        args: [dnsEncode(RECORD_NAME), PINS_KEY, text],
      });
    await setRecord('{not json');
    await expect(store.get('alice.changedhands-demo.eth')).rejects.toBeInstanceOf(CorruptPinRecordError);
    await expect(store.put(pin('alice.changedhands-demo.eth', 1n))).rejects.toBeInstanceOf(CorruptPinRecordError);
    expect(await store.readRecord()).toBe('{not json');

    // A malformed entry fails closed for its own name only.
    await setRecord(JSON.stringify({ 'alice.changedhands-demo.eth': { owner: 'nope' } }));
    await expect(store.get('alice.changedhands-demo.eth')).rejects.toBeInstanceOf(CorruptPinRecordError);
    expect(await store.get('bob.changedhands-demo.eth')).toBeNull();

    // The owner clears the record ('' reads as no pins), and the agent can pin again.
    await setRecord('');
    expect(await store.get('alice.changedhands-demo.eth')).toBeNull();
    await store.put(pin('alice.changedhands-demo.eth', 1n));
    expect((await store.get('alice.changedhands-demo.eth'))?.version).toBe(1n);
  });

  it('revoke → the agent write throws PinWriteRevokedError; reads still work', async () => {
    await revokePinRole(ownerDeps(), { resolver, agent: AGENT });
    expect(await hasPinRole(fork.publicClient, { resolver, agent: AGENT })).toBe(false);
    const err = await store.put(pin('carol.changedhands-demo.eth', 0n)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PinWriteRevokedError);
    expect((err as PinWriteRevokedError).code).toBe('PIN_WRITE_REVOKED');
    expect(revertName((err as PinWriteRevokedError).cause)).toBe('EACUnauthorizedAccountRoles');
    expect(await store.get('carol.changedhands-demo.eth')).toBeNull();
    expect((await store.get('alice.changedhands-demo.eth'))?.version).toBe(1n);
  });
});
