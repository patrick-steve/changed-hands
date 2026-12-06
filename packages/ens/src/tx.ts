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
  /** Re-simulations after a revert that follows our own recent write (stale RPC backend). Default 8. */
  staleRetries?: number;
  /** Wait before each such re-simulation, ms. Default 2500 (about a Sepolia block catching up). */
  staleDelayMs?: number;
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
 * When each wallet last mined a write. Public RPCs are load balanced: right
 * after our tx is mined, the next call can land on a backend that is a block
 * behind and simulate against stale state (seen on Sepolia: take's register
 * reverted LabelAlreadyRegistered just after its own unregister).
 */
const lastWriteAt = new WeakMap<object, number>();
const STALE_WINDOW_MS = 60_000;
const STALE_RETRIES = 8;
const STALE_DELAY_MS = 2_500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Simulate first so a revert surfaces as a decoded viem error (e.g.
 * EACUnauthorizedAccountRoles) before any gas is spent, then send and wait.
 */
export async function write(deps: WriteDeps, req: WriteRequest): Promise<Hex> {
  const { publicClient, walletClient } = deps;
  const params = {
    ...req,
    account: walletClient.account,
    chain: walletClient.chain,
  } as Parameters<PublicClient['simulateContract']>[0];
  let simulated: Awaited<ReturnType<PublicClient['simulateContract']>>;
  let gas: bigint;
  for (let attempt = 0; ; attempt++) {
    try {
      simulated = await publicClient.simulateContract(params);
      // Estimate here too: writeContract would otherwise estimate again, outside
      // this retry, and can hit the same stale backend (seen on Vercel).
      gas = await publicClient.estimateContractGas(params as Parameters<PublicClient['estimateContractGas']>[0]);
      break;
    } catch (e) {
      const recent = Date.now() - (lastWriteAt.get(walletClient) ?? 0) < STALE_WINDOW_MS;
      // A missing role is never stale state: fail at once.
      const permanent = /EACUnauthorized/.test(String((e as Error)?.message ?? e));
      if (!recent || permanent || attempt >= (deps.staleRetries ?? STALE_RETRIES)) throw e;
      await sleep(deps.staleDelayMs ?? STALE_DELAY_MS); // let the backend we hit catch up, then re-simulate
    }
  }
  const hash = await walletClient.writeContract({
    ...simulated.request,
    gas: (gas * 12n) / 10n,
  } as Parameters<EnsWalletClient['writeContract']>[0]);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  lastWriteAt.set(walletClient, Date.now());
  if (receipt.status !== 'success') throw new TxRevertedError(hash, req.functionName);
  return hash;
}

/** Latest block timestamp: chain time, so expiries stay right on a time-warped fork. */
export async function chainNow(publicClient: PublicClient): Promise<bigint> {
  return (await publicClient.getBlock()).timestamp;
}
