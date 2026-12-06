// Owner-signed override: the only way past a refusal or a transfer warning.
// The signature binds the chain, the name, the owner it will pay, and the
// version, so a signature cannot be replayed on another chain, for another name,
// another owner or a later re-registration. Verification is local ECDSA recovery: no network.
import { recoverMessageAddress } from 'viem';
import { normalizeName, sameAddress } from './decide';
import type { Hex } from './types';

/** Sepolia: the chain the demo runs on, and the default for GuardDeps.chainId. */
export const DEFAULT_CHAIN_ID = 11155111;

/**
 * The exact EIP-191 message an owner signs to override:
 * `soter:override:<chainId>:<name>:<currentOwnerLowercase>:<currentVersion>`.
 * The name is ENSIP-15 normalised. Frontend and back end must both build it with this helper.
 */
export function overrideMessage(name: string, owner: string, version: bigint, chainId: number = DEFAULT_CHAIN_ID): string {
  return `soter:override:${chainId}:${normalizeName(name)}:${owner.toLowerCase()}:${version.toString()}`;
}

export class OverrideRejectedError extends Error {
  override readonly name: string = 'OverrideRejectedError';
}

/**
 * A valid override for a payment that needs none: the name has its pinned owner
 * and version (e.g. an earlier override already re-pinned it). Nothing is paid, so
 * a retried or concurrent override can never pay twice.
 */
export class NothingToOverrideError extends OverrideRejectedError {
  override readonly name = 'NothingToOverrideError';
}

/**
 * Verify an override and return the recovered signer, or throw OverrideRejectedError.
 * Valid only if `expectedSigner` is configured, the claimed signer is that address,
 * and the signature over overrideMessage(name, owner, version) recovers to it.
 */
export async function verifyOverride(args: {
  name: string;
  owner: Hex;
  version: bigint;
  signature: Hex;
  claimedSigner: Hex;
  expectedSigner: Hex | undefined;
  chainId?: number;
}): Promise<Hex> {
  const { expectedSigner } = args;
  if (!expectedSigner) {
    throw new OverrideRejectedError('Override refused: no override signer is configured for this guard');
  }
  if (!sameAddress(args.claimedSigner, expectedSigner)) {
    throw new OverrideRejectedError(`Override refused: ${args.claimedSigner} is not the owner allowed to override`);
  }
  const message = overrideMessage(args.name, args.owner, args.version, args.chainId ?? DEFAULT_CHAIN_ID);
  let recovered: Hex;
  try {
    recovered = await recoverMessageAddress({ message, signature: args.signature });
  } catch (e) {
    throw new OverrideRejectedError(`Override refused: malformed signature (${e instanceof Error ? e.message.split('\n')[0] : String(e)})`);
  }
  if (!sameAddress(recovered, expectedSigner)) {
    throw new OverrideRejectedError(
      `Override refused: the signature is not the owner's signature over "${message}" ` +
        `(it may be for another chain, name, owner or version)`,
    );
  }
  return recovered;
}
