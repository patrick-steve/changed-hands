// The guard decision: a pure function of (pin, current snapshot, time).
// No I/O, no clock, no randomness: same inputs, same decision.
import { normalize } from 'viem/ens';
import { toVersion } from './pin';
import type { Decision, Hex, NameSnapshot, Pin } from './types';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/**
 * ENSIP-15 normalisation (via viem), after trimming surrounding whitespace.
 * "ＡLICE.demo.eth" (fullwidth) and "Alice.demo.eth" both become "alice.demo.eth",
 * exactly as a real resolver sees them, so they share one pin.
 * Throws on a name ENSIP-15 rejects, or an empty name.
 */
export function normalizeName(name: string): string {
  const normalized = normalize(name.trim());
  if (!normalized) throw new Error('ENS name is empty');
  return normalized;
}

/** normalizeName, or null when the name is not a valid ENS name. */
export function tryNormalizeName(name: string): string | null {
  try {
    return normalizeName(name);
  } catch {
    return null;
  }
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
 * 0. snapshot or pin name not ENSIP-15 normalised, or they differ -> refuse INVALID_NAME
 * 1. unregistered          -> refuse UNREGISTERED
 * 2. expired               -> refuse EXPIRED
 * 3. no resolved address   -> refuse NO_ADDRESS
 * 4. no pin                -> pin
 * 5. version changed       -> refuse VERSION_CHANGED
 * 6. owner changed         -> warn (transfer at the same version)
 * 7. otherwise             -> pay (address rotation by the same owner is fine)
 */
export function decide(pin: Pin | null, now: NameSnapshot, nowSec: number): Decision {
  const name = tryNormalizeName(now.name);
  if (name === null || name !== now.name) {
    return {
      kind: 'refuse',
      code: 'INVALID_NAME',
      reason: `"${now.name}" is not a normalised ENS name, so it cannot be checked`,
    };
  }
  if (pin !== null && pin.name !== name) {
    return {
      kind: 'refuse',
      code: 'INVALID_NAME',
      reason: `The pin is for "${pin.name}", not ${name}, so it cannot be used to check this payment`,
    };
  }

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

  // Compare as bigints: pins round-trip through JSON, where the version may arrive
  // as a string or number. An unreadable version on either side counts as changed.
  const pinnedVersion = toVersion(pin.version);
  const currentVersion = toVersion(now.version);
  if (pinnedVersion === null || currentVersion === null || pinnedVersion !== currentVersion) {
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
