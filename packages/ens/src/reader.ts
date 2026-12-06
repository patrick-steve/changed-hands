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
import { RegistryStatus, labelId, snapshotFromState, splitEthName, type RegistryState } from './state';

/** The viem surface the reader needs; any PublicClient satisfies it. */
export type EnsReadClient = Pick<PublicClient, 'readContract' | 'chain'>;

/**
 * Optional shortcut: return the registry that holds the CHILDREN of `parent`
 * (e.g. the demo UserRegistry for `changedhands-demo.eth`) to skip that
 * `getSubregistry` lookup, or undefined/null to discover it on-chain. Every
 * ancestor's state is still read, so a stale shortcut cannot hide a parent that
 * lapsed or was re-registered.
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
  /** States of the parent labels read on the way down, nearest first (empty for a 2LD). */
  ancestors: RegistryState[];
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

  const getState = (registry: Hex, label: string): Promise<RegistryState> =>
    client.readContract({ address: registry, abi: registryReadAbi, functionName: 'getState', args: [labelId(label)] });

  /**
   * Walk from the ETHRegistry down to the registry holding the leaf, reading the
   * state of EVERY ancestor label on the way. A subname is only as owned as its
   * parent: if the parent lapsed and was re-registered by someone else, the new
   * owner can recreate `alice` with the old owner, so the leaf alone looks
   * unchanged. Checking each ancestor (and folding its version in, see
   * snapshotFromState) closes that hole. `registryFor` only replaces the
   * getSubregistry lookup; it never skips an ancestor's state check.
   */
  async function locate(name: string): Promise<LabelLocation> {
    const labels = splitEthName(name);
    const label = labels[0]!;
    const ancestors: RegistryState[] = [];
    let registry: Hex | null = (await registryFor?.('eth')) || addresses().ethRegistry;
    // Ancestors top-down: for alice.demo.eth, just `demo` (held by the ETHRegistry).
    for (let i = labels.length - 2; i >= 1; i--) {
      const ancestor = labels[i]!;
      const state = await getState(registry, ancestor);
      ancestors.unshift(state);
      if (state.status !== RegistryStatus.REGISTERED || state.latestOwner.toLowerCase() === zeroAddress) {
        return { registry: null, label, labels, ancestors };
      }
      const override = await registryFor?.(labels.slice(i).join('.'));
      // getSubregistry returns 0 when the label is expired.
      const sub: Hex =
        override ||
        (await client.readContract({
          address: registry,
          abi: registryReadAbi,
          functionName: 'getSubregistry',
          args: [ancestor],
        }));
      if (sub.toLowerCase() === zeroAddress) return { registry: null, label, labels, ancestors };
      registry = sub;
    }
    return { registry, label, labels, ancestors };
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
    const [{ registry, label, labels, ancestors }, resolvedAddress] = await Promise.all([
      locate(name),
      resolveAddress(name),
    ]);
    const state = registry ? await getState(registry, label) : null;
    return snapshotFromState({ name: labels.join('.'), state, ancestors, resolvedAddress, readAt: clock() });
  }

  return { read, locate, resolveAddress };
}
