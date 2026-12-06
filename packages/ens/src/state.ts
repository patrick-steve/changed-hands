// Pure decoding of PermissionedRegistry state. No I/O.
//
// Spike findings this encodes (spike.md A1, PRD section 8):
// - `getState(labelhash)` returns (status, expiry, latestOwner, tokenId, resource).
// - The EAC version is the low 32 bits of `resource`
//   (LibLabel.withVersion(id, v) = id ^ uint32(id) ^ v). It starts at 0.
// - Role grants/revokes regenerate `tokenId` only; `resource` is unchanged, so we
//   pin the resource version, never the token id.
// - While a name is expired/AVAILABLE, `resource` already reports the NEXT scope
//   (eacVersionId + 1), so status decides: anything not REGISTERED has no owner.
import { keccak256, stringToBytes, zeroAddress } from 'viem';
import { normalize } from 'viem/ens';
import type { Hex, NameSnapshot } from '@changed-hands/core';

export const RegistryStatus = {
  AVAILABLE: 0,
  RESERVED: 1,
  REGISTERED: 2,
} as const;
export type RegistryStatus = (typeof RegistryStatus)[keyof typeof RegistryStatus];

/** Raw `getState` tuple, as viem decodes it. */
export interface RegistryState {
  status: number;
  expiry: bigint;
  latestOwner: Hex;
  tokenId: bigint;
  resource: bigint;
}

const LOW_32 = 0xffffffffn;

/** ENSv2 EAC version: the low 32 bits of a resource (or token) id. */
export function versionFromResource(resource: bigint): bigint {
  return resource & LOW_32;
}

/** LibLabel.id(label) = uint256(keccak256(bytes(label))). */
export function labelId(label: string): bigint {
  return BigInt(keccak256(stringToBytes(label)));
}

export class UnsupportedNameError extends Error {
  constructor(name: string, why: string) {
    super(`Unsupported name "${name}": ${why}`);
    this.name = 'UnsupportedNameError';
  }
}

/**
 * ENSIP-15 normalise and split a name into labels, leaf first.
 * Only `.eth` names are held by the ENSv2 ETHRegistry, so anything else throws.
 */
export function splitEthName(name: string): string[] {
  let normalized: string;
  try {
    normalized = normalize(name.trim());
  } catch (e) {
    throw new UnsupportedNameError(name, e instanceof Error ? e.message : String(e));
  }
  const labels = normalized.split('.');
  if (labels.length < 2 || labels[labels.length - 1] !== 'eth') {
    throw new UnsupportedNameError(name, 'expected a name under .eth, e.g. foo.eth');
  }
  if (labels.some((l) => l.length === 0)) throw new UnsupportedNameError(name, 'empty label');
  return labels;
}

/**
 * Turn a registry state into a NameSnapshot. The owner comes from the REGISTRY
 * only, never from the resolver: a flipped subname can keep resolving to the old
 * address through the parent's resolver (spike surprise 3).
 *
 * `state === null` means the label's registry could not be reached (a parent in
 * the chain is unregistered or expired): the name is unregistered.
 */
export function snapshotFromState(args: {
  name: string;
  state: RegistryState | null;
  resolvedAddress: Hex | null;
  readAt: number;
}): NameSnapshot {
  const { name, state, readAt } = args;
  const resolvedAddress =
    args.resolvedAddress && args.resolvedAddress.toLowerCase() !== zeroAddress ? args.resolvedAddress : null;
  if (state === null) {
    return { name, owner: null, resolvedAddress, version: 0n, expiresAt: 0, source: 'v2', readAt };
  }
  const registered = state.status === RegistryStatus.REGISTERED && state.latestOwner.toLowerCase() !== zeroAddress;
  return {
    name,
    owner: registered ? state.latestOwner : null,
    resolvedAddress,
    // Not REGISTERED: `resource` reports the next scope, which is meaningless to a
    // caller; owner === null already makes the guard refuse.
    version: registered ? versionFromResource(state.resource) : 0n,
    expiresAt: Number(state.expiry),
    source: 'v2',
    readAt,
  };
}
