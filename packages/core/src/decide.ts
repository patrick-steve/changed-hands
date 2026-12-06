// The guard decision: a pure function of (pin, current snapshot, time).
// No I/O, no clock, no randomness: same inputs, same decision.
import type { Decision, Hex, NameSnapshot, Pin } from './types';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** Lowercase + trim. ENS names are compared normalised everywhere in the guard. */
export function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

/** Checksum-agnostic address equality. */
export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

function isUnset(address: Hex | null): address is null {
  return address === null || address.toLowerCase() === ZERO_ADDRESS;
}

/** 0x1234…abcd */
export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

/** Human "time ago" for a duration in seconds: "just now", "2 minutes ago", "3 days ago". */
export function formatAgo(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 1) return 'just now';
  const s = Math.floor(seconds);
  if (s < 60) return plural(s, 'second');
  if (s < 3600) return plural(Math.floor(s / 60), 'minute');
  if (s < 86400) return plural(Math.floor(s / 3600), 'hour');
  return plural(Math.floor(s / 86400), 'day');
}

/**
 * Decide what to do with a payment to `now.name`, given the pin recorded on the
 * first payment (or null). Rules, in order (PRD section 5):
 *
 * 1. unregistered          -> refuse UNREGISTERED
 * 2. expired               -> refuse EXPIRED
 * 3. no resolved address   -> refuse NO_ADDRESS
 * 4. no pin                -> pin
 * 5. version changed       -> refuse VERSION_CHANGED
 * 6. owner changed         -> warn (transfer at the same version)
 * 7. otherwise             -> pay (address rotation by the same owner is fine)
 */
export function decide(pin: Pin | null, now: NameSnapshot, nowSec: number): Decision {
  const name = normalizeName(now.name);

  if (isUnset(now.owner)) {
    return {
      kind: 'refuse',
      code: 'UNREGISTERED',
      reason: `${name} is not registered, so there is no owner to pay`,
    };
  }

  if (now.expiresAt && now.expiresAt <= nowSec) {
    return {
      kind: 'refuse',
      code: 'EXPIRED',
      reason: `${name} expired ${formatAgo(nowSec - now.expiresAt)}, so anyone can re-register it`,
    };
  }

  if (isUnset(now.resolvedAddress)) {
    return {
      kind: 'refuse',
      code: 'NO_ADDRESS',
      reason: `${name} does not resolve to an address, so there is nowhere to pay`,
    };
  }

  if (pin === null) {
    return {
      kind: 'pin',
      reason: `First payment to ${name}: pinning owner ${shortAddress(now.owner)} at version ${now.version}`,
    };
  }

  if (now.version !== pin.version) {
    return {
      kind: 'refuse',
      code: 'VERSION_CHANGED',
      reason: `${name} changed hands: re-registered (version ${pin.version} → ${now.version})`,
    };
  }

  if (!sameAddress(now.owner, pin.owner)) {
    return {
      kind: 'warn',
      reason:
        `${name} was transferred to a new owner (${shortAddress(pin.owner)} → ${shortAddress(now.owner)}) ` +
        `at the same version: confirm before paying`,
    };
  }

  const rotated = !sameAddress(now.resolvedAddress, pin.resolvedAddress);
  return {
    kind: 'pay',
    reason: rotated
      ? `${name} has the same owner and version as pinned; the owner rotated its address to ${shortAddress(now.resolvedAddress)}`
      : `${name} has the same owner and version as pinned`,
  };
}
