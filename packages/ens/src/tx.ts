// Shared write plumbing: simulate (decoded revert reasons), send, wait, check.
import { toHex, type Abi, type Account, type Chain, type PublicClient, type Transport, type WalletClient } from 'viem';
import { packetToBytes } from 'viem/ens';
import { addressesFor, type EnsV2Addresses } from './addresses';
import type { Hex } from '@changed-hands/core';

export type EnsWalletClient = WalletClient<Transport, Chain, Account>;

export interface WriteDeps {
  publicClient: PublicClient;
  /** Signs and pays for every tx (the relayer / deployer). */
  walletClient: EnsWalletClient;
  /** Defaults to the addresses for the wallet client's chain. */
  addresses?: EnsV2Addresses;
}

export class TxRevertedError extends Error {
  constructor(
    readonly txHash: Hex,
    what: string,
  ) {
    super(`${what} reverted on-chain (tx ${txHash})`);
    this.name = 'TxRevertedError';
  }
}

export function addressesOf(deps: WriteDeps): EnsV2Addresses {
  return deps.addresses ?? addressesFor(deps.walletClient.chain.id);
}

/** DNS wire-format name, as the v2 resolvers and Universal Resolver take it. */
export function dnsEncode(name: string): Hex {
  return toHex(packetToBytes(name));
}

export interface WriteRequest {
  address: Hex;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
}

/**
 * Simulate first so a revert surfaces as a decoded viem error (e.g.
 * EACUnauthorizedAccountRoles) before any gas is spent, then send and wait.
 */
export async function write(deps: WriteDeps, req: WriteRequest): Promise<Hex> {
  const { publicClient, walletClient } = deps;
  const { request } = await publicClient.simulateContract({
    ...req,
    account: walletClient.account,
    chain: walletClient.chain,
  } as Parameters<PublicClient['simulateContract']>[0]);
  const hash = await walletClient.writeContract(request as Parameters<EnsWalletClient['writeContract']>[0]);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new TxRevertedError(hash, req.functionName);
  return hash;
}

/** Latest block timestamp: chain time, so expiries stay right on a time-warped fork. */
export async function chainNow(publicClient: PublicClient): Promise<bigint> {
  return (await publicClient.getBlock()).timestamp;
}
