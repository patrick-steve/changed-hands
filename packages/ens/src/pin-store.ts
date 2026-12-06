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

/**
 * The setText landed but reading the record back did not show our pin, twice:
 * another writer (another process, or another agent on the same key)
 * overwrote it. Nothing is pinned; `txHashes` are the writes that were lost.
 */
export class PinWriteUnverifiedError extends Error {
  readonly code = 'PIN_WRITE_UNVERIFIED';
  constructor(
    readonly pinName: string,
    readonly resolver: Hex,
    readonly key: string,
    readonly txHashes: Hex[],
  ) {
    super(
      `Pin for ${pinName} was written to "${key}" on ${resolver} (txs ${txHashes.join(', ')}) but was overwritten ` +
        `before it could be read back, even after a retry`,
    );
    this.name = 'PinWriteUnverifiedError';
  }
}

function isUnauthorized(e: unknown): boolean {
  if (!(e instanceof BaseError)) return false;
  const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  return revert?.data?.errorName === 'EACUnauthorizedAccountRoles';
}

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Pending puts per (resolver, record name, key), shared by EVERY EnsPinStore in
 * this process: two stores over the same record must not interleave their
 * read-modify-writes, or the later setText drops the earlier pin.
 */
const putQueues = new Map<string, Promise<unknown>>();

function enqueue<T>(queueKey: string, task: () => Promise<T>): Promise<T> {
  const run = (putQueues.get(queueKey) ?? Promise.resolve()).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  putQueues.set(queueKey, tail);
  void tail.then(() => {
    if (putQueues.get(queueKey) === tail) putQueues.delete(queueKey);
  });
  return run;
}

export class EnsPinStore implements PinStore {
  readonly key: string;
  readonly recordName: string;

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
   * Read-modify-write the whole map as the agent, then read it back.
   *
   * Puts to the same (resolver, record name, key) are serialised across every
   * EnsPinStore in this process, so two stores cannot drop each other's pins.
   * That is NOT a lock against other processes or agents writing the same key:
   * the read-back after each setText catches a pin lost to such a writer,
   * retries the read-modify-write once, then throws PinWriteUnverifiedError.
   */
  put(pin: Pin): Promise<{ txHash?: Hex }> {
    const queueKey = `${this.opts.resolver.toLowerCase()}|${this.recordName}|${this.key}`;
    return enqueue(queueKey, () => this.putVerified(pin));
  }

  private async putVerified(pin: Pin): Promise<{ txHash?: Hex }> {
    const txHashes: Hex[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      txHashes.push(await this.putOnce(pin));
      if (await this.holds(pin)) return { txHash: txHashes[txHashes.length - 1] };
    }
    throw new PinWriteUnverifiedError(pinKey(pin.name), this.opts.resolver, this.key, txHashes);
  }

  /** Whether the record currently holds exactly `pin`. */
  private async holds(pin: Pin): Promise<boolean> {
    const stored = pinFromMap(await this.all(), pin.name);
    return (
      stored !== null &&
      sameAddress(stored.owner, pin.owner) &&
      sameAddress(stored.resolvedAddress, pin.resolvedAddress) &&
      stored.version === pin.version &&
      stored.pinnedAt === pin.pinnedAt
    );
  }

  private async putOnce(pin: Pin): Promise<Hex> {
    // all() throws on a corrupt record, so a put never overwrites one (and with
    // it every other pin): the owner has to clear or repair the record first.
    const next = withPin(await this.all(), pin);
    try {
      return await write(this.opts, {
        address: this.opts.resolver,
        abi: permissionedResolverAbi,
        functionName: 'setText',
        args: [dnsEncode(this.recordName), this.key, encodePinMap(next)],
      });
    } catch (e) {
      if (isUnauthorized(e)) {
        throw new PinWriteRevokedError(this.opts.walletClient.account.address, this.opts.resolver, this.key, { cause: e });
      }
      throw e;
    }
  }
}
