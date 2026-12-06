/**
 * Pure mapping from the guard's types (`@changed-hands/core`: bigint
 * versions, unix SECONDS, nullable owners) to the API contract
 * (`../types`: number versions, epoch MILLISECONDS, `Hex` owners).
 *
 * Every field is copied explicitly, never spread, so nothing the API does
 * not define leaks out. That matters for JSON: the governed payer's outcome
 * carries a bigint `bloxTxId`, and `JSON.stringify` throws on bigint.
 */
import { formatAgo } from '@changed-hands/core';
import type { NameSnapshot, Pin as CorePin, SafePayResult } from '@changed-hands/core';

import type { Hex, NameState, PayResult, Pin } from '../types';

export const ZERO_ADDRESS: Hex = '0x0000000000000000000000000000000000000000';

/**
 * A version as a JSON number. Never throws: it runs after money may have moved
 * (mapping a pay result), so a strange value must not turn a payment into a 500.
 * The reader folds ancestor versions in (`leaf | parent << 32 | ...`), so values
 * can exceed 32 bits; beyond 2^53 the number is approximate (display only; the
 * guard compares the exact bigints). Unreadable values read as 0.
 */
export function versionToNumber(version: bigint | number | string): number {
  let v: bigint;
  try {
    v = typeof version === 'bigint' ? version : BigInt(version);
  } catch {
    return 0;
  }
  return v < 0n ? 0 : Number(v);
}

/** Unix seconds to epoch milliseconds (0 stays 0 = unknown). */
export const secToMs = (sec: number): number => Math.round(sec * 1000);

export type PendingTx = NonNullable<NameState['pendingTx']>;

export function toApiPin(pin: CorePin, extras: { recordTx?: Hex } = {}): Pin {
  const out: Pin = {
    name: pin.name,
    owner: pin.owner,
    version: versionToNumber(pin.version),
    pinnedAt: secToMs(pin.pinnedAt),
  };
  if (extras.recordTx) out.recordTx = extras.recordTx;
  return out;
}

export function toNameState(
  snapshot: NameSnapshot,
  pin: Pin | null,
  pendingTx?: PendingTx,
): NameState {
  const state: NameState = {
    name: snapshot.name,
    owner: snapshot.owner ?? ZERO_ADDRESS,
    resolvedAddress: snapshot.resolvedAddress ?? ZERO_ADDRESS,
    version: versionToNumber(snapshot.version),
    expiresAt: secToMs(snapshot.expiresAt),
    pin,
  };
  if (pendingTx) state.pendingTx = { kind: pendingTx.kind, txHash: pendingTx.txHash };
  return state;
}

/**
 * "alice-7k2q.demo.eth changed hands 2 minutes ago. It isn't Alice's any
 * more." Never "belongs to someone else": the new owner may be anyone.
 */
export function changedHandsReason(name: string, changedAtSec: number | undefined, nowSec: number): string {
  const ago = changedAtSec === undefined ? 'recently' : formatAgo(nowSec - changedAtSec);
  return `${name} changed hands ${ago}. It isn't Alice's any more.`;
}

export interface PayContext {
  /** Now, in unix seconds (pin write failures are stamped with it). */
  nowSec: number;
  /** When the current registration happened (unix seconds), if known. */
  changedAtSec?: number;
  /** The relayer's re-registration tx for this name, if this instance saw it. */
  takeTx?: Hex;
  /** The tx that wrote the effective pin, if this instance saw it. */
  recordTx?: Hex;
  pendingTx?: PendingTx;
}

/**
 * The pin a PayResult reports. On PIN_WRITE_FAILED it is the pin the guard
 * TRIED to write, marked `recordWriteFailed` (the stored pin is unchanged).
 * When nothing was ever pinned (e.g. a first pay to a name that has
 * expired) it is the snapshot the guard saw, so the UI has something to show.
 */
function payPin(r: SafePayResult, ctx: PayContext): Pin {
  const failed = r.decision.kind === 'refuse' && r.decision.code === 'PIN_WRITE_FAILED';
  if (failed || !r.pin) {
    const pin: Pin = {
      name: r.current.name,
      owner: r.current.owner ?? ZERO_ADDRESS,
      version: versionToNumber(r.current.version),
      pinnedAt: secToMs(ctx.nowSec),
    };
    if (failed) pin.recordWriteFailed = true;
    return pin;
  }
  return toApiPin(r.pin, recordTxOf(r, ctx));
}

/** The tx that wrote the stored pin: this call's write, else what the caller remembers. */
function recordTxOf(r: SafePayResult, ctx: PayContext): { recordTx?: Hex } {
  const recordTx = r.pinWrite?.txHash ?? ctx.recordTx;
  return recordTx ? { recordTx } : {};
}

/** SafePayResult -> PayResult. Pure; never throws for a well-formed result. */
export function toPayResult(r: SafePayResult, ctx: PayContext): PayResult {
  const pin = payPin(r, ctx);
  const storedPin = r.pin ? toApiPin(r.pin, recordTxOf(r, ctx)) : null;
  const versionChanged = r.decision.kind === 'refuse' && r.decision.code === 'VERSION_CHANGED';

  let reason = r.reason;
  if (r.verdict === 'refused' && versionChanged) {
    reason = changedHandsReason(r.current.name, ctx.changedAtSec, ctx.nowSec);
  } else if (r.verdict === 'paid' && r.override) {
    reason = `Owner approved paying the new owner of ${r.current.name}. Re-pinned at ENSv2 version ${versionToNumber(r.current.version)}.`;
  }

  const out: PayResult = {
    verdict: r.verdict,
    reason,
    pin,
    current: toNameState(r.current, storedPin, ctx.pendingTx),
  };
  if (r.payment) out.payment = { txHash: r.payment.txHash, amount: r.payment.amount, to: r.payment.to };
  if (r.governance) {
    const g: NonNullable<PayResult['governance']> = {
      status: r.governance.status,
      txHash: r.governance.txHash,
      account: r.governance.account,
    };
    if (r.governance.reason !== undefined) g.reason = r.governance.reason;
    // The owner's on-chain allowlist approval made during THIS call (first pay, override).
    if (r.allow?.txHash) g.approvalTx = r.allow.txHash;
    out.governance = g;
  }
  const reRegistrationTx = r.reRegistrationTx ?? (versionChanged ? ctx.takeTx : undefined);
  if (reRegistrationTx) out.reRegistrationTx = reRegistrationTx;
  return out;
}
