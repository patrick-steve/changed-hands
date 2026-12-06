// The owner delegates (and takes back) the agent's right to write pins: an EAC
// role on ONE text key of the owner's PermissionedResolver (spike.md A4).
//
// grantRoles is disabled on this resolver (EACCannotGrantRoles); the setter-based
// grant is the supported path. The resource is uint256(keccak256(key)) and the
// role ROLE_SET_TEXT (1 << 4), whatever name is in the setter calldata.
import { encodeFunctionData, keccak256, stringToBytes, type PublicClient } from 'viem';
import { permissionedResolverAbi } from './abis';
import type { Hex } from '@changed-hands/core';
import { PINS_KEY } from './pin-json';
import { RESOLVER_ROLES } from './roles';
import { dnsEncode, write, type WriteDeps } from './tx';

export interface PinRoleOptions {
  /** The owner's PermissionedResolver. */
  resolver: Hex;
  agent: Hex;
  /** Name used in the setter calldata; only the key matters to decodeSetter. */
  recordName?: string;
  key?: string;
}

/** EAC resource for a text key: uint256(keccak256(key)). */
export function textKeyResource(key = PINS_KEY): bigint {
  return BigInt(keccak256(stringToBytes(key)));
}

/**
 * Owner grants the agent ROLE_SET_TEXT on the pins key only:
 * grantSetterRoles(abi.encodeCall(setText, (name, key, "")), agent).
 * `owner` is a WriteDeps whose wallet is the resolver owner.
 */
export async function grantPinRole(owner: WriteDeps, opts: PinRoleOptions): Promise<{ txHash: Hex }> {
  const setter = encodeFunctionData({
    abi: permissionedResolverAbi,
    functionName: 'setText',
    args: [dnsEncode(opts.recordName ?? 'eth'), opts.key ?? PINS_KEY, ''],
  });
  const txHash = await write(owner, {
    address: opts.resolver,
    abi: permissionedResolverAbi,
    functionName: 'grantSetterRoles',
    args: [setter, opts.agent],
  });
  return { txHash };
}

/** Owner revokes it: revokeRoles(uint256(keccak256(key)), ROLE_SET_TEXT, agent). */
export async function revokePinRole(owner: WriteDeps, opts: PinRoleOptions): Promise<{ txHash: Hex }> {
  const txHash = await write(owner, {
    address: opts.resolver,
    abi: permissionedResolverAbi,
    functionName: 'revokeRoles',
    args: [textKeyResource(opts.key), RESOLVER_ROLES.SET_TEXT, opts.agent],
  });
  return { txHash };
}

/** Whether `agent` currently holds ROLE_SET_TEXT on the pins key. */
export async function hasPinRole(
  publicClient: PublicClient,
  opts: Pick<PinRoleOptions, 'resolver' | 'agent' | 'key'>,
): Promise<boolean> {
  const bitmap = await publicClient.readContract({
    address: opts.resolver,
    abi: permissionedResolverAbi,
    functionName: 'roles',
    args: [textKeyResource(opts.key), opts.agent],
  });
  return (bitmap & RESOLVER_ROLES.SET_TEXT) !== 0n;
}
