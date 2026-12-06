// Owner-signed override: the only way past a refusal or a transfer warning.
// The signature binds the name, the owner it will pay, and the version, so a
// signature cannot be replayed for another name, another owner or a later
// re-registration. Verification is local ECDSA recovery: no network.
import { recoverMessageAddress } from 'viem';
import { normalizeName, sameAddress } from './decide';
import type { Hex } from './types';

/**
 * The exact EIP-191 message an owner signs to override:
 * `changed-hands:override:<name>:<currentOwnerLowercase>:<currentVersion>`.
 * Frontend and back end must both build it with this helper.
 */
export function overrideMessage(name: string, owner: string, version: bigint): string {
  return `changed-hands:override:${normalizeName(name)}:${owner.toLowerCase()}:${version.toString()}`;
}

export class OverrideRejectedError extends Error {
  override readonly name = 'OverrideRejectedError';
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
}): Promise<Hex> {
  const { expectedSigner } = args;
  if (!expectedSigner) {
    throw new OverrideRejectedError('Override refused: no override signer is configured for this guard');
  }
  if (!sameAddress(args.claimedSigner, expectedSigner)) {
    throw new OverrideRejectedError(`Override refused: ${args.claimedSigner} is not the owner allowed to override`);
  }
  const message = overrideMessage(args.name, args.owner, args.version);
  let recovered: Hex;
  try {
    recovered = await recoverMessageAddress({ message, signature: args.signature });
  } catch (e) {
    throw new OverrideRejectedError(`Override refused: malformed signature (${e instanceof Error ? e.message.split('\n')[0] : String(e)})`);
  }
  if (!sameAddress(recovered, expectedSigner)) {
    throw new OverrideRejectedError(
      `Override refused: the signature is not the owner's signature over "${message}" ` +
        `(it may be for another name, owner or version)`,
    );
  }
  return recovered;
}
