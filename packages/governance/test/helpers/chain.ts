import { createRequire } from 'node:module';
import {
  createPublicClient,
  createWalletClient,
  custom,
  parseEther,
  toHex,
  type Chain,
  type CustomTransport,
  type EIP1193Provider,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

// Hardhat 2 is CommonJS and finds hardhat.config.cjs from the package directory (vitest's cwd).
const require = createRequire(import.meta.url);

export type TestWallet = WalletClient<CustomTransport, Chain, PrivateKeyAccount>;

export interface TestChain {
  provider: EIP1193Provider;
  publicClient: PublicClient;
  /** A fresh funded wallet with a random key: the same local-signing path as production. */
  wallet(): Promise<TestWallet>;
  setBalance(address: Hex, eth: string): Promise<void>;
  /** Fork Sepolia at `blockNumber` (resets all local state). */
  fork(rpcUrl: string, blockNumber: bigint): Promise<void>;
}

export async function hardhatChain(): Promise<TestChain> {
  const hre = require('hardhat') as { network: { provider: EIP1193Provider } };
  const provider = hre.network.provider;
  const transport = custom(provider);
  const publicClient = createPublicClient({ chain: sepolia, transport, pollingInterval: 50 }) as PublicClient;

  const setBalance = async (address: Hex, eth: string) => {
    await provider.request({
      method: 'hardhat_setBalance' as never,
      params: [address, toHex(parseEther(eth))] as never,
    });
  };

  return {
    provider,
    publicClient,
    setBalance,
    async wallet() {
      const account = privateKeyToAccount(generatePrivateKey());
      await setBalance(account.address, '10');
      return createWalletClient({ account, chain: sepolia, transport }) as TestWallet;
    },
    async fork(rpcUrl, blockNumber) {
      await provider.request({
        method: 'hardhat_reset' as never,
        params: [{ forking: { jsonRpcUrl: rpcUrl, blockNumber: Number(blockNumber) } }] as never,
      });
    },
  };
}
