import { describe, expect, it, vi } from 'vitest';
import { write, type WriteDeps } from '../src/tx';

const REQ = { address: '0x0000000000000000000000000000000000000001', abi: [], functionName: 'register', args: [] } as const;

function fakes(simulate: () => Promise<unknown>) {
  let n = 0;
  const publicClient = {
    simulateContract: vi.fn(simulate),
    estimateContractGas: vi.fn(async () => 100_000n),
    waitForTransactionReceipt: vi.fn(async () => ({ status: 'success' })),
  };
  const walletClient = {
    account: { address: '0x00000000000000000000000000000000000000aa' },
    chain: { id: 11155111 },
    writeContract: vi.fn(async () => `0x${(++n).toString(16).padStart(64, '0')}`),
  };
  return { publicClient, walletClient, deps: { publicClient, walletClient, staleDelayMs: 1 } as unknown as WriteDeps };
}

describe('write: stale RPC backend after our own tx', () => {
  it('re-simulates a revert that follows our own recent write, then sends', async () => {
    let calls = 0;
    const f = fakes(async () => {
      calls++;
      // 1st write simulates fine; 2nd write's first simulation sees stale state.
      if (calls === 2) throw new Error('LabelAlreadyRegistered');
      return { request: {} };
    });
    await write(f.deps, REQ);
    await expect(write(f.deps, REQ)).resolves.toMatch(/^0x/);
    expect(f.publicClient.simulateContract).toHaveBeenCalledTimes(3);
    expect(f.walletClient.writeContract).toHaveBeenCalledTimes(2);
  });

  it('retries a stale gas estimate too, and sends with explicit gas (no second estimate)', async () => {
    const f = fakes(async () => ({ request: {} }));
    let est = 0;
    f.publicClient.estimateContractGas = vi.fn(async () => {
      est++;
      if (est === 2) throw new Error('LabelAlreadyRegistered');
      return 100_000n;
    });
    await write(f.deps, REQ);
    await expect(write(f.deps, REQ)).resolves.toMatch(/^0x/);
    expect(f.publicClient.estimateContractGas).toHaveBeenCalledTimes(3);
    expect(f.walletClient.writeContract).toHaveBeenLastCalledWith(expect.objectContaining({ gas: 120_000n }));
  });

  it('a revert with no recent write of ours fails at once (no retry)', async () => {
    const f = fakes(async () => {
      throw new Error('EACUnauthorizedAccountRoles');
    });
    await expect(write(f.deps, REQ)).rejects.toThrow('EACUnauthorizedAccountRoles');
    expect(f.publicClient.simulateContract).toHaveBeenCalledTimes(1);
  });

  it('gives up after staleRetries and surfaces the revert', async () => {
    let calls = 0;
    const f = fakes(async () => {
      if (++calls === 1) return { request: {} };
      throw new Error('LabelAlreadyRegistered');
    });
    await write(f.deps, REQ);
    await expect(write({ ...f.deps, staleRetries: 2 }, REQ)).rejects.toThrow('LabelAlreadyRegistered');
    expect(f.publicClient.simulateContract).toHaveBeenCalledTimes(1 + 3);
  });

  it('a missing EAC role is never retried, even right after our own write', async () => {
    let calls = 0;
    const f = fakes(async () => {
      if (++calls === 1) return { request: {} };
      throw new Error('EACUnauthorizedAccountRoles(0x01, 0x02)');
    });
    await write(f.deps, REQ);
    await expect(write(f.deps, REQ)).rejects.toThrow('EACUnauthorized');
    expect(f.publicClient.simulateContract).toHaveBeenCalledTimes(2);
  });
});
