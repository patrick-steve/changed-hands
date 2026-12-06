// Guard: the only way a Changed Hands agent pays a name.
// It reads the name, asks the pure decide() what to do, and drives the pin store
// and the governed account accordingly. All I/O is injected; nothing here touches
// the network directly.
import { decide, sameAddress, tryNormalizeName } from './decide';
import { DEFAULT_CHAIN_ID, NothingToOverrideError, OverrideRejectedError, verifyOverride } from './override';
import type {
  Decision,
  GuardDeps,
  Hex,
  NameReader,
  NameSnapshot,
  PayOutcome,
  Payer,
  Pin,
  PinStore,
  SafePayOptions,
  SafePayResult,
} from './types';

/** Thrown when the governed account allows a payment the guard refused. Funds may have moved: alert loudly. */
export class GuardInvariantError extends Error {
  override readonly name = 'GuardInvariantError';
  /** The governed account's outcome that broke the invariant (status 'allowed'). */
  readonly outcome: PayOutcome;
  /** The payee the guard refused. */
  readonly target: Hex;
  /** The guard's refusal. */
  readonly decision: Extract<Decision, { kind: 'refuse' }>;

  constructor(
    message: string,
    details: { outcome: PayOutcome; target: Hex; decision: Extract<Decision, { kind: 'refuse' }> },
  ) {
    super(message);
    this.outcome = details.outcome;
    this.target = details.target;
    this.decision = details.decision;
  }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const systemClock = () => Math.floor(Date.now() / 1000);

export const PIN_WRITE_FAILED_REASON =
  "Couldn't record the pin (agent's record permission revoked?), so not paying a new payee.";

type Base = Omit<SafePayResult, 'verdict'>;

export class Guard {
  private readonly reader: NameReader;
  private readonly store: PinStore;
  private readonly payer: Payer;
  private readonly clock: () => number;
  private readonly attemptOnRefuse: boolean;
  private readonly overrideSigner: Hex | undefined;
  private readonly chainId: number;
  /** Tail of the safePay queue: each call waits for the previous one to settle. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(deps: GuardDeps) {
    this.reader = deps.reader;
    this.store = deps.store;
    this.payer = deps.payer;
    this.clock = deps.clock ?? systemClock;
    this.attemptOnRefuse = deps.attemptOnRefuse ?? true;
    this.overrideSigner = deps.overrideSigner;
    this.chainId = deps.chainId ?? DEFAULT_CHAIN_ID;
  }

  /**
   * Check a name and pay it, pin it, warn, or refuse.
   *
   * Calls are serialised per Guard instance: each runs its whole read → decide →
   * pin → allow → pay sequence exclusively. Without this, two concurrent calls (e.g.
   * a prompt-injected parallel tool call) could race between the refusal path's
   * isAllowed() check and its pay(): another call allowlists the payee in between,
   * and the "rejected" attempt really pays. The lock is released whether a call
   * resolves or throws (like `finally`), so an error never deadlocks later calls.
   *
   * The lock is per process and per instance. Multi-instance deployments rely on
   * the governed account's own on-chain check (and the invariant error if it ever
   * allows a refused payee), plus the demo backend using one guard per request flow.
   */
  safePay(name: string, amount: string, opts: SafePayOptions = {}): Promise<SafePayResult> {
    const run = this.queue.then(() => this.safePayExclusive(name, amount, opts));
    // Keep the chain alive regardless of this call's outcome; the caller still sees its own rejection.
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async safePayExclusive(name: string, amount: string, opts: SafePayOptions): Promise<SafePayResult> {
    const nowSec = this.clock();
    const key = tryNormalizeName(name);
    if (key === null) {
      // Not a valid ENS name (ENSIP-15): nothing to read, nothing to pay.
      const reason = `"${name.trim()}" is not a valid ENS name, so it cannot be checked`;
      if (opts.overrideBy) throw new OverrideRejectedError(`Override refused: ${reason}`);
      return {
        verdict: 'refused',
        decision: { kind: 'refuse', code: 'INVALID_NAME', reason },
        reason,
        pin: null,
        current: { name: name.trim(), owner: null, resolvedAddress: null, version: 0n, expiresAt: 0, source: 'v2', readAt: nowSec },
        attemptSkipped: 'attempt skipped: invalid name',
      };
    }

    // The reader, the pin store and the override message all use the same ENSIP-15 key.
    const [current, pin] = await Promise.all([this.reader.read(key), this.store.get(key)]);
    const decision: Decision =
      current.name === key
        ? decide(pin, current, nowSec)
        : {
            kind: 'refuse',
            code: 'INVALID_NAME',
            reason: `Asked for ${key} but the name reader returned "${current.name}", so it cannot be checked`,
          };
    const base: Base = { decision, reason: decision.reason, pin, current };
    if (decision.kind === 'refuse' && decision.code === 'VERSION_CHANGED' && current.registrationTx) {
      base.reRegistrationTx = current.registrationTx;
    }

    if (opts.overrideBy) {
      return this.payWithOverride(base, key, current, pin, decision, amount, nowSec, opts.overrideBy);
    }

    switch (decision.kind) {
      case 'pin':
        return this.pinAndPay(base, key, current, amount, nowSec);
      case 'pay':
        return this.payPinned(base, key, current, pin, amount, nowSec);
      case 'warn':
        if (!opts.confirmTransfer) return { ...base, verdict: 'warn' };
        return this.pinAndPay(base, key, current, amount, nowSec);
      case 'refuse':
        return this.refuse(base, key, current, decision, amount);
    }
  }

  /**
   * Owner-signed override. The signature is verified first, whatever the decision,
   * and an invalid or missing one throws before any pin, allowlist or pay call.
   * A valid one re-pins to the current owner and version, allowlists and pays.
   * It cannot unlock a name with nothing safe to pay (unregistered, expired, no address).
   */
  private async payWithOverride(
    base: Base,
    key: string,
    current: NameSnapshot,
    pin: Pin | null,
    decision: Decision,
    amount: string,
    nowSec: number,
    overrideBy: NonNullable<SafePayOptions['overrideBy']>,
  ): Promise<SafePayResult> {
    if (!current.owner) {
      throw new OverrideRejectedError(`Override refused: ${decision.reason}`);
    }
    const signer = await verifyOverride({
      name: key,
      owner: current.owner,
      version: current.version,
      signature: overrideBy.signature,
      claimedSigner: overrideBy.signer,
      expectedSigner: this.overrideSigner,
      chainId: this.chainId,
    });
    if (decision.kind === 'refuse' && decision.code !== 'VERSION_CHANGED') {
      throw new OverrideRejectedError(`Override refused: ${decision.reason}`);
    }
    // Only a changed-hands refusal or a transfer warning can be overridden. Decided
    // inside the lock, so of two concurrent (or retried) overrides only the first
    // pays: it re-pins, and the second then sees a plain "pay" and is refused.
    if (decision.kind === 'pay' || decision.kind === 'pin') {
      throw new NothingToOverrideError(`Override refused: nothing to override (${decision.reason})`);
    }
    const withOverride: Base = {
      ...base,
      override: { signer },
      reason: `${decision.reason}; paying the new owner on the agent owner's signed override`,
    };
    return this.pinAndPay(withOverride, key, current, amount, nowSec);
  }

  /** Pin the current owner/version, allowlist the resolved address, then pay it. */
  private async pinAndPay(base: Base, key: string, current: NameSnapshot, amount: string, nowSec: number): Promise<SafePayResult> {
    const { owner, to } = payable(current);
    const result: Base = { ...base };
    const failed = await this.writePin(result, { name: key, owner, resolvedAddress: to, version: current.version, pinnedAt: nowSec });
    if (failed) return failed;
    result.allow = { to, ...(await this.payer.allow(to)) };
    return settle(result, await this.payer.pay(to, amount), to, amount);
  }

  /** Same owner, same version. If the owner rotated its address, re-pin and allowlist the new one first. */
  private async payPinned(
    base: Base,
    key: string,
    current: NameSnapshot,
    pin: Pin | null,
    amount: string,
    nowSec: number,
  ): Promise<SafePayResult> {
    const { owner, to } = payable(current);
    const result: Base = { ...base };
    if (!pin || !sameAddress(pin.resolvedAddress, to)) {
      const failed = await this.writePin(result, { name: key, owner, resolvedAddress: to, version: current.version, pinnedAt: nowSec });
      if (failed) return failed;
      result.allow = { to, ...(await this.payer.allow(to)) };
    } else if (!(await this.payer.isAllowed(to))) {
      // Pinned but not allowlisted: an earlier allow() failed after the pin write.
      // The pin already covers this exact address, so finish the job instead of
      // leaving the name stranded.
      result.allow = { to, ...(await this.payer.allow(to)) };
    }
    return settle(result, await this.payer.pay(to, amount), to, amount);
  }

  /**
   * Write a pin, failing CLOSED. If the write fails (e.g. the owner revoked the
   * agent's record permission), return a PIN_WRITE_FAILED refusal: no allowlist,
   * no payment. Paying a new payee without a record would make the next call after
   * a dropcatch look like a first payment. Paying an already-pinned, unchanged name
   * needs no write, so it keeps working after a revoke.
   * Returns null when the pin was written.
   */
  private async writePin(result: Base, pin: Pin): Promise<SafePayResult | null> {
    try {
      const { txHash } = await this.store.put(pin);
      result.pinWrite = txHash ? { txHash } : {};
      result.pin = pin;
      return null;
    } catch (e) {
      const { override: _override, ...rest } = result;
      return {
        ...rest,
        verdict: 'refused',
        decision: { kind: 'refuse', code: 'PIN_WRITE_FAILED', reason: PIN_WRITE_FAILED_REASON },
        reason: PIN_WRITE_FAILED_REASON,
        pinWrite: { failed: true, error: errorMessage(e) },
        attemptSkipped: 'attempt skipped: pin write failed',
      };
    }
  }

  /**
   * Refuse: never allowlist anything. Optionally submit the attempt anyway so the
   * governed account rejects it on-chain, an independent second line of defence.
   */
  private async refuse(
    base: Base,
    key: string,
    current: NameSnapshot,
    decision: Extract<Decision, { kind: 'refuse' }>,
    amount: string,
  ): Promise<SafePayResult> {
    const target = current.resolvedAddress;
    if (!this.attemptOnRefuse) return { ...base, verdict: 'refused', attemptSkipped: 'attempt skipped: attemptOnRefuse is off' };
    if (decision.code === 'INVALID_NAME') return { ...base, verdict: 'refused', attemptSkipped: 'attempt skipped: invalid name' };
    if (!target) return { ...base, verdict: 'refused', attemptSkipped: 'attempt skipped: no resolved address' };
    // The allowlist is global, not per name. If the payee is already on it (the
    // pinned owner of this name, or of any other name, e.g. a dropcatcher who was
    // paid once via mal.demo.eth), the "attempt" would really move funds. Skip it.
    if (await this.payer.isAllowed(target)) {
      return { ...base, verdict: 'refused', attemptSkipped: 'attempt skipped: payee already whitelisted for another name' };
    }

    // Last-resort detector: the account must reject a payee we just saw is not allowlisted.
    const outcome = await this.payer.pay(target, amount);
    if (outcome.status === 'allowed') {
      throw new GuardInvariantError(
        `CRITICAL: the governed account ${outcome.account} allowed a payment of ${amount} to ${target} ` +
          `for ${key} (tx ${outcome.txHash}), but the guard refused it (${decision.code}: ${decision.reason}). ` +
          `The allowlist must not include the new owner's address.`,
        { outcome, target, decision },
      );
    }
    return { ...base, verdict: 'refused', governance: outcome };
  }
}

/** decide() only returns pin/pay/warn for snapshots with an owner and an address; assert it for the types. */
function payable(current: NameSnapshot): { owner: Hex; to: Hex } {
  if (!current.owner || !current.resolvedAddress) {
    throw new Error(`Guard: ${current.name} has no owner or resolved address to pay`);
  }
  return { owner: current.owner, to: current.resolvedAddress };
}

function settle(result: Base, outcome: PayOutcome, to: Hex, amount: string): SafePayResult {
  if (outcome.status === 'allowed') {
    return { ...result, verdict: 'paid', governance: outcome, payment: { txHash: outcome.txHash, amount, to } };
  }
  const why = outcome.reason ? ` (${outcome.reason})` : '';
  return {
    ...result,
    verdict: 'refused',
    governance: outcome,
    reason: `${result.reason}, but the governed account rejected the payment on-chain${why}`,
  };
}
