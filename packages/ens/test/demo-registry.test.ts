// Offline: take()'s failure handling around the addr record (review N2), against fake clients.
import { describe, expect, it } from 'vitest';
import type { Hex } from '@changed-hands/core';
import { SEPOLIA } from '../src/addresses';
import { PartialTakeError, demoRegistry } from '../src/demo-registry';
import { RegistryStatus } from '../src/state';
import type { WriteDeps } from '../src/tx';

const REGISTRY = '0x00000000000000000000000000000000000000d1' as const;
const RESOLVER = '0x00000000000000000000000000000000000000d2' as const;
const RELAYER = '0x00000000000000000000000000000000000000d3' as const;
const BURNER = '0x00000000000000000000000000000000000000d4' as const;

/** Fake clients: every write succeeds except `setAddress` for its first `addrFailures` attempts. */
function fakeDeps(opts: { addrFailures: number; live?: boolean }) {
  const sent: string[] = [];
  let addrAttempts = 0;
  const hashOf = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
  const publicClient = {
    readContract: async () => ({
      status: opts.live === false ? RegistryStatus.AVAILABLE : RegistryStatus.REGISTERED,
      expiry: 0n,
      latestOwner: RELAYER,
      tokenId: 0n,
      resource: 0n,
    }),
    simulateContract: async (req: { functionName: string }) => {
      if (req.functionName === 'setAddress' && addrAttempts++ < opts.addrFailures) {
        throw new Error(`setAddress attempt ${addrAttempts} failed`);
      }
      return { request: req };
    },
    estimateContractGas: async () => 100_000n,
    waitForTransactionReceipt: async () => ({ status: 'success' }),
    getBlock: async () => ({ timestamp: 1_000n }),
  };
  const walletClient = {
    account: { address: RELAYER },
    chain: { id: 11155111 },
    writeContract: async (req: { functionName: string }) => {
      sent.push(req.functionName);
      return hashOf(sent.length);
    },
  };
  const deps = { publicClient, walletClient, addresses: SEPOLIA, staleRetries: 0 } as unknown as WriteDeps;
  const reg = demoRegistry({ ...deps, registry: REGISTRY, parent: 'demo.eth', resolver: RESOLVER });
  return { reg, sent, hashOf, attempts: () => addrAttempts };
}

describe('take', () => {
  it('flips the name: unregister, register, setAddress', async () => {
    const { reg, sent, hashOf } = fakeDeps({ addrFailures: 0 });
    const r = await reg.take('alice', BURNER);
    expect(sent).toEqual(['unregister', 'register', 'setAddress']);
    expect(r).toMatchObject({ name: 'alice.demo.eth', owner: BURNER, unregistered: true });
    expect(r.txHashes).toEqual([hashOf(1), hashOf(2), hashOf(3)]);
  });

  it('retries setAddress once when it fails after register', async () => {
    const { reg, sent, attempts } = fakeDeps({ addrFailures: 1 });
    const r = await reg.take('alice', BURNER);
    expect(attempts()).toBe(2);
    expect(sent).toEqual(['unregister', 'register', 'setAddress']);
    expect(r.txHashes).toHaveLength(3);
  });

  it('throws PartialTakeError with the landed tx hashes when the retry fails too', async () => {
    const { reg, sent, hashOf, attempts } = fakeDeps({ addrFailures: 2 });
    const err = await reg.take('alice', BURNER).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(PartialTakeError);
    const e = err as PartialTakeError;
    expect(attempts()).toBe(2);
    expect(sent).toEqual(['unregister', 'register']);
    expect(e).toMatchObject({ code: 'PARTIAL_TAKE', fullName: 'alice.demo.eth', owner: BURNER });
    expect(e.txHashes).toEqual([hashOf(1), hashOf(2)]);
    expect((e.cause as Error).message).toBe('setAddress attempt 2 failed');
    expect(e.message).toContain(hashOf(2));
  });

  it('a name that is not live is registered without an unregister', async () => {
    const { reg, sent } = fakeDeps({ addrFailures: 2, live: false });
    const err = await reg.take('alice', BURNER).catch((e: unknown) => e);
    expect(sent).toEqual(['register']);
    expect((err as PartialTakeError).txHashes).toHaveLength(1);
  });
});
