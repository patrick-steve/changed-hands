// Demo registry ops on a UserRegistry proxy (spike.md A3, PRD section 8).
//
// - The demo parent (e.g. changedhands-demo.eth) points at its own UserRegistry,
//   so subnames can be registered with any expiry (no 28-day minimum, no grace).
// - "Take this name" = unregister + register to the new owner, an instant flip
//   that bumps the EAC version by one. The relayer needs the registrar +
//   unregister root roles; it never needs the owner's key.
// - The flip ALWAYS sets a resolver and an addr record for the new owner. A
//   subname without its own resolver falls back to the parent's resolver and can
//   keep resolving to the OLD owner's address (spike surprise 3).
import { encodeFunctionData, keccak256, stringToBytes, zeroAddress } from 'viem';
import {
  permissionedResolverAbi,
  registryReadAbi,
  registryWriteAbi,
  verifiableFactoryAbi,
} from './abis';
import type { Hex } from '@changed-hands/core';
import { ALL_ROLES, COIN_TYPE_ETH } from './roles';
import { RegistryStatus, labelId } from './state';
import { addressesOf, chainNow, dnsEncode, write, type WriteDeps } from './tx';

/** Default subname lifetime when none is given. */
export const DEFAULT_TTL_SEC = 3600;

export interface ProxyDeployment {
  address: Hex;
  /** Present only when this call deployed it. */
  txHash?: Hex;
  deployed: boolean;
}

/** Deterministic VerifiableFactory salt for a purpose string. */
export function saltFor(purpose: string): bigint {
  return BigInt(keccak256(stringToBytes(`changed-hands:${purpose}`)));
}

async function deployProxy(
  deps: WriteDeps,
  impl: Hex | undefined,
  salt: bigint,
  initData: Hex,
  what: string,
): Promise<ProxyDeployment> {
  const { verifiableFactory } = addressesOf(deps);
  if (!verifiableFactory || !impl) throw new Error(`No VerifiableFactory/${what} implementation on this chain`);
  const address = await deps.publicClient.readContract({
    address: verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'predictProxyAddress',
    args: [deps.walletClient.account.address, salt],
  });
  const code = await deps.publicClient.getCode({ address });
  if (code && code !== '0x') return { address, deployed: false };
  const txHash = await write(deps, {
    address: verifiableFactory,
    abi: verifiableFactoryAbi,
    functionName: 'deployProxy',
    args: [impl, salt, initData],
  });
  return { address, txHash, deployed: true };
}

/**
 * Deploy (or find) a UserRegistry proxy via VerifiableFactory, with `admin`
 * holding every root role. Idempotent: the address is predicted from
 * (sender, salt) and an existing proxy is returned as is.
 */
export function deployUserRegistry(
  deps: WriteDeps,
  opts: { salt: bigint; admin?: Hex },
): Promise<ProxyDeployment> {
  const admin = opts.admin ?? deps.walletClient.account.address;
  const init = encodeFunctionData({
    abi: registryWriteAbi,
    functionName: 'initialize',
    args: [[{ account: admin, roleBitmap: ALL_ROLES }]],
  });
  return deployProxy(deps, addressesOf(deps).userRegistryImpl, opts.salt, init, 'UserRegistry');
}

/** Deploy (or find) a per-user PermissionedResolver proxy with `admin` holding every role. */
export function deployPermissionedResolver(
  deps: WriteDeps,
  opts: { salt: bigint; admin?: Hex },
): Promise<ProxyDeployment> {
  const admin = opts.admin ?? deps.walletClient.account.address;
  const init = encodeFunctionData({
    abi: permissionedResolverAbi,
    functionName: 'initialize',
    args: [[{ account: admin, roleBitmap: ALL_ROLES }], []],
  });
  return deployProxy(deps, addressesOf(deps).permissionedResolverImpl, opts.salt, init, 'PermissionedResolver');
}

export interface DemoRegistryConfig extends WriteDeps {
  /** The UserRegistry proxy holding the demo subnames. */
  registry: Hex;
  /** Parent name, e.g. changedhands-demo.eth. */
  parent: string;
  /** Resolver for subnames (the PermissionedResolver the relayer can write). */
  resolver?: Hex;
}

export interface RegisterResult {
  name: string;
  owner: Hex;
  expiresAt: number;
  txHashes: Hex[];
}

/**
 * A take whose registry flip landed but whose addr record could not be set, even
 * after one retry. The name is owned by `owner` on-chain (its version already
 * moved) but may still resolve to the previous owner's address. `txHashes` are
 * the txs that did land (unregister, register), for the UI and for a manual fix.
 */
export class PartialTakeError extends Error {
  readonly code = 'PARTIAL_TAKE';
  constructor(
    readonly fullName: string,
    readonly owner: Hex,
    readonly txHashes: Hex[],
    options?: { cause?: unknown },
  ) {
    super(
      `${fullName} was re-registered to ${owner} (txs ${txHashes.join(', ')}) but its addr record could not be ` +
        `set after a retry, so it may still resolve to the previous owner`,
      options,
    );
    this.name = 'PartialTakeError';
  }
}

export function demoRegistry(cfg: DemoRegistryConfig) {
  const fullName = (label: string) => `${label}.${cfg.parent}`;

  async function expiryIn(ttlSec: number): Promise<bigint> {
    return (await chainNow(cfg.publicClient)) + BigInt(ttlSec);
  }

  /** Point `label`'s addr (coin type 60) at `addr` on the resolver. */
  async function setAddr(label: string, addr: Hex, resolver = cfg.resolver): Promise<{ txHash: Hex }> {
    if (!resolver) throw new Error('setAddr: no resolver configured');
    const txHash = await write(cfg, {
      address: resolver,
      abi: permissionedResolverAbi,
      functionName: 'setAddress',
      args: [dnsEncode(fullName(label)), COIN_TYPE_ETH, addr],
    });
    return { txHash };
  }

  /**
   * Register `label` to `owner` for `ttlSec` seconds of chain time, with a
   * resolver and (optionally) an addr record. Reverts with
   * LabelAlreadyRegistered if the label is still live: use `take` to flip it.
   */
  async function registerLabel(
    label: string,
    owner: Hex,
    opts: { ttlSec?: number; resolver?: Hex; addr?: Hex } = {},
  ): Promise<RegisterResult> {
    const resolver = opts.resolver ?? cfg.resolver ?? zeroAddress;
    const expiry = await expiryIn(opts.ttlSec ?? DEFAULT_TTL_SEC);
    const txHashes: Hex[] = [];
    txHashes.push(
      await write(cfg, {
        address: cfg.registry,
        abi: registryWriteAbi,
        functionName: 'register',
        args: [label, owner, zeroAddress, resolver, 0n, expiry],
      }),
    );
    if (opts.addr) {
      if (resolver === zeroAddress) throw new Error('registerLabel: addr needs a resolver');
      txHashes.push((await setAddr(label, opts.addr, resolver)).txHash);
    }
    return { name: fullName(label), owner, expiresAt: Number(expiry), txHashes };
  }

  /** Unregister a live label (instant expiry; bumps the EAC version). */
  async function unregister(label: string): Promise<{ txHash: Hex }> {
    const txHash = await write(cfg, {
      address: cfg.registry,
      abi: registryWriteAbi,
      functionName: 'unregister',
      args: [labelId(label)],
    });
    return { txHash };
  }

  /**
   * "Take this name": flip `label` to `newOwner` right now. Unregisters it if it
   * is still live, re-registers it to `newOwner` with a resolver, and points the
   * addr record at `newOwner`, so it cannot fall back to the parent's resolver
   * and keep resolving to the old owner. The EAC version goes up by exactly one.
   */
  async function take(
    label: string,
    newOwner: Hex,
    opts: { ttlSec?: number; resolver?: Hex } = {},
  ): Promise<RegisterResult & { unregistered: boolean }> {
    const resolver = opts.resolver ?? cfg.resolver;
    if (!resolver) throw new Error('take: a resolver is required so the name stops resolving to the old owner');
    const state = await cfg.publicClient.readContract({
      address: cfg.registry,
      abi: registryReadAbi,
      functionName: 'getState',
      args: [labelId(label)],
    });
    const txHashes: Hex[] = [];
    const live = state.status === RegistryStatus.REGISTERED || state.status === RegistryStatus.RESERVED;
    if (live) txHashes.push((await unregister(label)).txHash);
    const reg = await registerLabel(label, newOwner, { ttlSec: opts.ttlSec, resolver });
    txHashes.push(...reg.txHashes);
    // The name now belongs to newOwner, but until the addr record is set it can
    // still resolve to the old owner. Retry once; then fail loudly with what landed.
    let addrTx: Hex;
    try {
      addrTx = (await setAddr(label, newOwner, resolver)).txHash;
    } catch {
      try {
        addrTx = (await setAddr(label, newOwner, resolver)).txHash;
      } catch (e) {
        throw new PartialTakeError(reg.name, newOwner, txHashes, { cause: e });
      }
    }
    return { ...reg, txHashes: [...txHashes, addrTx], unregistered: live };
  }

  return { registerLabel, take, setAddr, unregister, fullName };
}

export type DemoRegistry = ReturnType<typeof demoRegistry>;
