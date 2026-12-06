// In-process Hardhat network forking Sepolia, driven by viem.
//
// Env:
//   SEPOLIA_RPC_URL  fork source (default: publicnode)
//   FORK_BLOCK       block number to fork at. Default: the RPC's head minus
//                    FORK_HEAD_LAG. publicnode load-balances across nodes that
//                    keep only ~128 blocks of state, so an old block fails unless
//                    its state is already in the local RPC cache.
//
// All fork traffic goes through test/fork/rpc-cache.ts, which caches block-pinned
// state reads in packages/ens/.hardhat-cache/rpc and retries transient errors.
// EDR asks for the same slots over and over; straight against publicnode the
// setup story took ~15 minutes, through the cache ~25 s. Rerunning with the
// FORK_BLOCK it prints replays almost entirely from disk.
//
// Every assertion in the fork tests is either about state the test wrote itself
// or about long-lived Sepolia names, so any recent block is deterministic enough.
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
import { startRpcCache } from './rpc-cache';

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
  const cache = await startRpcCache(SEPOLIA_RPC_URL, path.join(packageRoot, '.hardhat-cache', 'rpc'));
  console.log(`fork: Sepolia at block ${blockNumber} (replay from cache with FORK_BLOCK=${blockNumber})`);
  const hre = await createHardhatRuntimeEnvironment(
    {
      paths: { cache: path.join(packageRoot, '.hardhat-cache') },
      networks: {
        sepoliaFork: {
          type: 'edr-simulated',
          chainType: 'l1',
          chainId: sepolia.id,
          forking: { url: cache.url, blockNumber },
        },
      },
    },
    {},
    packageRoot,
  );
  const conn = await hre.network.connect('sepoliaFork');
  const transport = custom(conn.provider as unknown as EIP1193Provider);
  // Hardhat automines: poll receipts fast instead of viem's 4 s default.
  const publicClient = createPublicClient({ chain: sepolia, transport, pollingInterval: 50 });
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
    stop: async () => {
      await conn.close();
      await cache.close();
      console.log(cache.stats());
    },
  };
}

export type Fork = Awaited<ReturnType<typeof startFork>>;
