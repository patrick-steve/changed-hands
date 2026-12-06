// EnsPinStore: pins as ONE text record (`changedhands.pins`) on the owner's
// PermissionedResolver, written by the AGENT through an EAC role scoped to that
// key only (spike.md A4, PRD section 8).
//
//   owner:  grantSetterRoles(abi.encodeCall(setText, (name, "changedhands.pins", "")), agent)
//   agent:  setText(name, "changedhands.pins", json)   ← can write this key and nothing else
//   owner:  revokeRoles(uint256(keccak256("changedhands.pins")), ROLE_SET_TEXT, agent)
//
// The role is per (resolver, key), not per name: the agent could write the pins
// key under any name on this resolver, but no other record anywhere.
import {
  BaseError,
  ContractFunctionRevertedError,
  decodeFunctionResult,
  encodeFunctionData,
  type PublicClient,
} from 'viem';
import { namehash } from 'viem/ens';
import { permissionedResolverAbi, textResolverAbi } from './abis';
import type { Hex, Pin, PinStore } from '@changed-hands/core';
import { PINS_KEY, decodePinMap, encodePinMap, pinFromMap, pinKey, withPin, type PinMap } from './pin-map';
import { dnsEncode, write, type EnsWalletClient } from './tx';

/**
 * The agent no longer holds (or never held) the setter role for the pins key, so
 * the resolver rejected the write. The guard reports this as `pinWrite.failed`.
 */
export class PinWriteRevokedError extends Error {
  readonly code = 'PIN_WRITE_REVOKED';
  constructor(
    readonly agent: Hex,
    readonly resolver: Hex,
    readonly key: string,
    options?: { cause?: unknown },
  ) {
    super(`Agent ${agent} has no role to write "${key}" on resolver ${resolver} (revoked by the owner)`, options);
    this.name = 'PinWriteRevokedError';
  }
}

export interface EnsPinStoreOptions {
  publicClient: PublicClient;
  /** The AGENT's wallet: it signs setText with its delegated role. */
  walletClient: EnsWalletClient;
  /** The owner's PermissionedResolver. */
  resolver: Hex;
  /** The owner's name the record lives under, e.g. changedhands-demo.eth. */
  recordName: string;
  /** Text record key; defaults to `changedhands.pins`. */
  key?: string;
}

function isUnauthorized(e: unknown): boolean {
  if (!(e instanceof BaseError)) return false;
  const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  return revert?.data?.errorName === 'EACUnauthorizedAccountRoles';
}

export class EnsPinStore implements PinStore {
  readonly key: string;
  readonly recordName: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly opts: EnsPinStoreOptions) {
    this.key = opts.key ?? PINS_KEY;
    this.recordName = pinKey(opts.recordName);
  }

  /**
   * The raw text record; '' when it is unset (a successful read of an empty
   * record). A revert and transport errors both throw: a record that cannot be
   * read must never look like an empty one, or the guard would re-pin whoever
   * owns the name now.
   */
  async readRecord(): Promise<string> {
    const call = encodeFunctionData({
      abi: textResolverAbi,
      functionName: 'text',
      args: [namehash(this.recordName), this.key],
    });
    const result = await this.opts.publicClient.readContract({
      address: this.opts.resolver,
      abi: permissionedResolverAbi,
      functionName: 'resolve',
      args: [dnsEncode(this.recordName), call],
    });
    return decodeFunctionResult({ abi: textResolverAbi, functionName: 'text', data: result });
  }

  /** Every entry. Throws CorruptPinRecordError when the record is not a JSON object. */
  async all(): Promise<PinMap> {
    return decodePinMap(await this.readRecord());
  }

  /**
   * The pin for `name`; null only when the record is empty or has no entry for
   * it. A corrupt record or a malformed entry throws CorruptPinRecordError.
   */
  async get(name: string): Promise<Pin | null> {
    return pinFromMap(await this.all(), name);
  }

  /**
   * Read-modify-write the whole map as the agent. Calls on one store are queued so
   * concurrent puts cannot drop each other's pins.
   */
  put(pin: Pin): Promise<{ txHash?: Hex }> {
    const run = this.queue.then(() => this.putNow(pin));
    this.queue = run.catch(() => {});
    return run;
  }

  private async putNow(pin: Pin): Promise<{ txHash?: Hex }> {
    // all() throws on a corrupt record, so a put never overwrites one (and with
    // it every other pin): the owner has to clear or repair the record first.
    const next = withPin(await this.all(), pin);
    try {
      const txHash = await write(this.opts, {
        address: this.opts.resolver,
        abi: permissionedResolverAbi,
        functionName: 'setText',
        args: [dnsEncode(this.recordName), this.key, encodePinMap(next)],
      });
      return { txHash };
    } catch (e) {
      if (isUnauthorized(e)) {
        throw new PinWriteRevokedError(this.opts.walletClient.account.address, this.opts.resolver, this.key, { cause: e });
      }
      throw e;
    }
  }
}
