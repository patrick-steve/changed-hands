// In-process Hardhat network forking Sepolia, driven by viem.
//
// Env:
//   SEPOLIA_RPC_URL  fork source (default: publicnode)
//   FORK_BLOCK       block number to pin. With an archive RPC, pin one: runs are
//                    deterministic and EDR caches every RPC response on disk
//                    (packages/ens/.hardhat-cache), so repeat runs are offline.
//                    Default: the RPC's head minus FORK_HEAD_LAG, fixed for the
//                    whole run. publicnode load-balances across nodes that keep
//                    only ~128 blocks of state, so an older pin fails at random
//                    with "historical state ... is not available".
//
// Every assertion in the fork tests is either about state the test wrote itself
// or about long-lived Sepolia names, so a recent head is deterministic enough.
import { createHardhatRuntimeEnvironment } from 'hardhat/hre';
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  custom,
  parseEther,
  type Address,
  type EIP1193Provider,
} from 'viem';
import { sepolia } from 'viem/chains';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FORK = process.env.FORK === '1';
export const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
/** Blocks behind the head to fork at when FORK_BLOCK is unset (stays inside publicnode's state window). */
export const FORK_HEAD_LAG = 8n;

async function forkBlock(): Promise<bigint> {
  if (process.env.FORK_BLOCK) return BigInt(process.env.FORK_BLOCK);
  const res = await fetch(SEPOLIA_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
  });
  const { result } = (await res.json()) as { result: string };
  return BigInt(result) - FORK_HEAD_LAG;
}

export async function startFork() {
  const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const blockNumber = await forkBlock();
  const hre = await createHardhatRuntimeEnvironment(
    {
      paths: { cache: path.join(packageRoot, '.hardhat-cache') },
      networks: {
        sepoliaFork: {
          type: 'edr-simulated',
          chainType: 'l1',
          chainId: sepolia.id,
          forking: { url: SEPOLIA_RPC_URL, blockNumber },
        },
      },
    },
    {},
    packageRoot,
  );
  const conn = await hre.network.connect('sepoliaFork');
  const transport = custom(conn.provider as unknown as EIP1193Provider);
  const publicClient = createPublicClient({ chain: sepolia, transport });
  const testClient = createTestClient({ chain: sepolia, mode: 'hardhat', transport });

  /** A wallet client for any address: impersonated and funded with 10 ETH. */
  async function walletFor(address: Address) {
    await testClient.impersonateAccount({ address });
    await testClient.setBalance({ address, value: parseEther('10') });
    return createWalletClient({ chain: sepolia, transport, account: address });
  }

  /** Advance chain time and mine one block. */
  async function warp(seconds: number) {
    await testClient.increaseTime({ seconds });
    await testClient.mine({ blocks: 1 });
  }

  return {
    publicClient,
    testClient,
    walletFor,
    warp,
    forkBlock: blockNumber,
    stop: () => conn.close(),
  };
}

export type Fork = Awaited<ReturnType<typeof startFork>>;
