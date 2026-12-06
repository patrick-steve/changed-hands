// Offline: EnsPinStore's fail-closed reads (review B2) and serialised, verified puts
// (review S1) against a fake resolver.
import { describe, expect, it } from 'vitest';
import { ContractFunctionRevertedError, encodeFunctionResult, type Abi } from 'viem';
import { serializePin, type Hex, type Pin } from '@changed-hands/core';
import { permissionedResolverAbi, textResolverAbi } from '../src/abis';
import { CorruptPinRecordError, PINS_KEY } from '../src/pin-map';
import { EnsPinStore, PinWriteUnverifiedError } from '../src/pin-store';

const RESOLVER = '0x00000000000000000000000000000000000000e1' as const;
const AGENT = '0x00000000000000000000000000000000000000a6' as const;
const RECORD = 'changedhands-demo.eth';

const pin = (name: string, version: bigint): Pin => ({
  name,
  owner: '0x000000000000000000000000000000000000a11c',
  resolvedAddress: '0x000000000000000000000000000000000000a11c',
  version,
  pinnedAt: 1_765_000_000,
});

/** One shared on-chain text record behind a fake resolver; setText replaces it. */
function fakeResolver(initial = '') {
  // clobber: how many of our next setTexts another writer immediately overwrites with '{}'.
  const chain = { record: initial, setTexts: [] as string[], revertReads: false, clobber: 0 };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const publicClient = {
    readContract: async () => {
      await tick();
      if (chain.revertReads) {
        throw new ContractFunctionRevertedError({ abi: permissionedResolverAbi as Abi, functionName: 'resolve' });
      }
      return encodeFunctionResult({ abi: textResolverAbi, functionName: 'text', result: chain.record });
    },
    simulateContract: async (req: unknown) => {
      await tick();
      return { request: req };
    },
    waitForTransactionReceipt: async () => ({ status: 'success' }),
  };
  const walletClient = {
    account: { address: AGENT },
    chain: { id: 11155111 },
    writeContract: async (req: { functionName: string; args: readonly unknown[] }) => {
      await tick();
      expect(req.functionName).toBe('setText');
      expect(req.args[1]).toBe(PINS_KEY);
      chain.record = req.args[2] as string;
      chain.setTexts.push(chain.record);
      if (chain.clobber > 0) {
        chain.clobber--;
        chain.record = '{}';
      }
      return `0x${chain.setTexts.length.toString(16).padStart(64, '0')}` as Hex;
    },
  };
  const store = (resolver: Hex = RESOLVER) =>
    new EnsPinStore({
      publicClient: publicClient as never,
      walletClient: walletClient as never,
      resolver,
      recordName: RECORD,
    });
  return { chain, store };
}

describe('EnsPinStore reads fail closed (review B2)', () => {
  it("an empty record ('' from a successful read) is no pins", async () => {
    const { store } = fakeResolver('');
    expect(await store().get('alice.changedhands-demo.eth')).toBeNull();
    expect(await store().all()).toEqual({});
  });

  it('a corrupt record throws on get and put, and put does not overwrite it', async () => {
    const { chain, store } = fakeResolver('{not json');
    await expect(store().get('alice.changedhands-demo.eth')).rejects.toBeInstanceOf(CorruptPinRecordError);
    await expect(store().put(pin('alice.changedhands-demo.eth', 0n))).rejects.toBeInstanceOf(CorruptPinRecordError);
    expect(chain.setTexts).toEqual([]);
    expect(chain.record).toBe('{not json');
  });

  it('a malformed entry throws for its name only', async () => {
    const good = pin('bob.changedhands-demo.eth', 2n);
    const { store } = fakeResolver(
      JSON.stringify({ 'alice.changedhands-demo.eth': { owner: 'nope' }, [good.name]: serializePin(good) }),
    );
    await expect(store().get('alice.changedhands-demo.eth')).rejects.toBeInstanceOf(CorruptPinRecordError);
    expect(await store().get(good.name)).toEqual(good);
  });

  it('a reverting read throws instead of reading as an empty record', async () => {
    const { chain, store } = fakeResolver('');
    chain.revertReads = true;
    await expect(store().readRecord()).rejects.toBeInstanceOf(ContractFunctionRevertedError);
    await expect(store().get('alice.changedhands-demo.eth')).rejects.toBeInstanceOf(ContractFunctionRevertedError);
    await expect(store().put(pin('alice.changedhands-demo.eth', 0n))).rejects.toThrow();
    expect(chain.setTexts).toEqual([]);
  });
});

describe('EnsPinStore puts (review S1)', () => {
  it('two store instances over the same record serialise: both pins land, no retries needed', async () => {
    const { chain, store } = fakeResolver('');
    const [a, b] = [store(), store()];
    await Promise.all([a.put(pin('bob.changedhands-demo.eth', 4n)), b.put(pin('dave.changedhands-demo.eth', 2n))]);
    expect(Object.keys(JSON.parse(chain.record)).sort()).toEqual([
      'bob.changedhands-demo.eth',
      'dave.changedhands-demo.eth',
    ]);
    // Exactly one setText each: the shared queue, not the read-back retry, kept both.
    expect(chain.setTexts).toHaveLength(2);
  });

  it('many concurrent puts across instances all land', async () => {
    const { chain, store } = fakeResolver('');
    const names = Array.from({ length: 6 }, (_, i) => `p${i}.changedhands-demo.eth`);
    await Promise.all(names.map((n, i) => store().put(pin(n, BigInt(i)))));
    expect(Object.keys(JSON.parse(chain.record)).sort()).toEqual(names);
    expect(chain.setTexts).toHaveLength(names.length);
  });

  it('a failed put does not block the queue', async () => {
    const { chain, store } = fakeResolver('{not json');
    const first = store().put(pin('bob.changedhands-demo.eth', 1n));
    const second = first.catch(() => null).then(() => {
      chain.record = '';
      return store().put(pin('dave.changedhands-demo.eth', 1n));
    });
    await expect(first).rejects.toBeInstanceOf(CorruptPinRecordError);
    await second;
    expect(Object.keys(JSON.parse(chain.record))).toEqual(['dave.changedhands-demo.eth']);
  });

  it('read-back: a pin overwritten by another writer is written again once', async () => {
    const { chain, store } = fakeResolver('');
    chain.clobber = 1;
    const { txHash } = await store().put(pin('bob.changedhands-demo.eth', 4n));
    expect(chain.setTexts).toHaveLength(2);
    expect(txHash).toBe(`0x${'2'.padStart(64, '0')}`);
    expect(await store().get('bob.changedhands-demo.eth')).toEqual(pin('bob.changedhands-demo.eth', 4n));
  });

  it('read-back: overwritten twice → PinWriteUnverifiedError with both tx hashes', async () => {
    const { chain, store } = fakeResolver('');
    chain.clobber = 2;
    const err = await store()
      .put(pin('Bob.ChangedHands-Demo.eth', 4n))
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PinWriteUnverifiedError);
    const e = err as PinWriteUnverifiedError;
    expect(e).toMatchObject({ code: 'PIN_WRITE_UNVERIFIED', pinName: 'bob.changedhands-demo.eth', key: PINS_KEY });
    expect(e.txHashes).toEqual([`0x${'1'.padStart(64, '0')}`, `0x${'2'.padStart(64, '0')}`]);
    expect(chain.setTexts).toHaveLength(2);
  });
});
