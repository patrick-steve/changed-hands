// ENSv2 NameReader: registry owner + EAC version + expiry, and the resolved
// address through the Universal Resolver.
import {
  BaseError,
  ContractFunctionRevertedError,
  decodeFunctionResult,
  encodeFunctionData,
  toHex,
  zeroAddress,
  type PublicClient,
} from 'viem';
import { namehash, packetToBytes } from 'viem/ens';
import { addrResolverAbi, registryReadAbi, universalResolverAbi } from './abis';
import { addressesFor, type EnsV2Addresses } from './addresses';
import type { Hex, NameReader, NameSnapshot } from '@changed-hands/core';
import { labelId, snapshotFromState, splitEthName, type RegistryState } from './state';

/** The viem surface the reader needs; any PublicClient satisfies it. */
export type EnsReadClient = Pick<PublicClient, 'readContract' | 'chain'>;

/**
 * Optional shortcut: return the registry that holds the CHILDREN of `parent`
 * (e.g. the demo UserRegistry for `changedhands-demo.eth`) to skip the on-chain
 * walk, or undefined/null to discover it via `getSubregistry`.
 */
export type RegistryFor = (parent: string) => Hex | null | undefined | Promise<Hex | null | undefined>;

export interface NameReaderOptions {
  client: EnsReadClient;
  registryFor?: RegistryFor;
  /** Defaults to the addresses for `client.chain.id`. */
  addresses?: EnsV2Addresses;
  /** Unix seconds; defaults to the system clock. Used for `readAt` only. */
  clock?: () => number;
}

export interface LabelLocation {
  /** Registry holding `label`, or null when a parent is unregistered/expired. */
  registry: Hex | null;
  label: string;
  labels: string[];
}

/** True when a viem error is an on-chain revert (as opposed to a transport failure). */
export function isRevert(e: unknown): boolean {
  return e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError) !== null;
}

export function createNameReader(opts: NameReaderOptions): NameReader & {
  locate(name: string): Promise<LabelLocation>;
  resolveAddress(name: string): Promise<Hex | null>;
} {
  const { client, registryFor } = opts;
  const clock = opts.clock ?? (() => Math.floor(Date.now() / 1000));
  const addresses = () => {
    if (opts.addresses) return opts.addresses;
    const id = client.chain?.id;
    if (id === undefined) throw new Error('createNameReader: pass `addresses` or a client with a chain');
    return addressesFor(id);
  };

  /** Registry holding the children of labels.slice(1) (leaf-first labels). */
  async function registryHolding(labels: string[]): Promise<Hex | null> {
    const parentLabels = labels.slice(1);
    const parent = parentLabels.join('.');
    const override = await registryFor?.(parent);
    if (override) return override;
    if (parent === 'eth') return addresses().ethRegistry;
    const grandRegistry = await registryHolding(parentLabels);
    if (!grandRegistry) return null;
    // getSubregistry returns 0 when the parent label is expired.
    const sub = await client.readContract({
      address: grandRegistry,
      abi: registryReadAbi,
      functionName: 'getSubregistry',
      args: [parentLabels[0]!],
    });
    return sub.toLowerCase() === zeroAddress ? null : sub;
  }

  async function locate(name: string): Promise<LabelLocation> {
    const labels = splitEthName(name);
    return { registry: await registryHolding(labels), label: labels[0]!, labels };
  }

  async function resolveAddress(name: string): Promise<Hex | null> {
    const normalized = splitEthName(name).join('.');
    const data = encodeFunctionData({ abi: addrResolverAbi, functionName: 'addr', args: [namehash(normalized)] });
    try {
      const [result] = await client.readContract({
        address: addresses().universalResolver,
        abi: universalResolverAbi,
        functionName: 'resolve',
        args: [toHex(packetToBytes(normalized)), data],
      });
      const addr = decodeFunctionResult({ abi: addrResolverAbi, functionName: 'addr', data: result });
      return addr.toLowerCase() === zeroAddress ? null : addr;
    } catch (e) {
      // No resolver / no record reverts in the Universal Resolver: that is "no address",
      // not an error. Transport failures propagate so callers fail closed and retry.
      if (isRevert(e)) return null;
      throw e;
    }
  }

  async function read(name: string): Promise<NameSnapshot> {
    const [{ registry, label, labels }, resolvedAddress] = await Promise.all([locate(name), resolveAddress(name)]);
    let state: RegistryState | null = null;
    if (registry) {
      state = await client.readContract({
        address: registry,
        abi: registryReadAbi,
        functionName: 'getState',
        args: [labelId(label)],
      });
    }
    return snapshotFromState({ name: labels.join('.'), state, resolvedAddress, readAt: clock() });
  }

  return { read, locate, resolveAddress };
}
