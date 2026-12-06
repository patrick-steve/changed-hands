// Pin (de)serialisation. Pins live in a JSON text record, and JSON has no bigint,
// so `version` is stored as a decimal string. Pin stores should use these helpers.
import type { Hex, Pin } from './types';

/** A pin as stored in JSON: identical to Pin except `version` is a decimal string. */
export interface PinJson {
  name: string;
  owner: Hex;
  resolvedAddress: Hex;
  version: string;
  pinnedAt: number;
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** A version as a bigint, from a bigint, a safe integer or a decimal string; null if it is anything else. */
export function toVersion(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value >= 0n ? value : null;
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  return null;
}

export function serializePin(pin: Pin): PinJson {
  return {
    name: pin.name,
    owner: pin.owner,
    resolvedAddress: pin.resolvedAddress,
    version: pin.version.toString(),
    pinnedAt: pin.pinnedAt,
  };
}

/** Parse a stored pin (a PinJson object or its JSON string). Throws on anything malformed. */
export function parsePin(value: unknown): Pin {
  const raw: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (typeof raw !== 'object' || raw === null) throw new Error('parsePin: not an object');
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.name) throw new Error('parsePin: missing name');
  if (typeof r.owner !== 'string' || !ADDRESS.test(r.owner)) throw new Error('parsePin: invalid owner');
  if (typeof r.resolvedAddress !== 'string' || !ADDRESS.test(r.resolvedAddress)) {
    throw new Error('parsePin: invalid resolvedAddress');
  }
  const version = toVersion(r.version);
  if (version === null) throw new Error('parsePin: invalid version');
  if (typeof r.pinnedAt !== 'number' || !Number.isFinite(r.pinnedAt)) throw new Error('parsePin: invalid pinnedAt');
  return {
    name: r.name,
    owner: r.owner as Hex,
    resolvedAddress: r.resolvedAddress as Hex,
    version,
    pinnedAt: r.pinnedAt,
  };
}
