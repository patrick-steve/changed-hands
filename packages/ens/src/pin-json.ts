// The `changedhands.pins` text record: ONE JSON map of normalised name → pin.
// Pure encode/decode, no I/O.
//
// Why one record: PermissionedResolver roles are scoped per (resolver, key), not
// per name (spike.md A4), so a key per payee would need an owner tx per pin.
//
// Entry format matches core's PinJson / serializePin (version as a decimal string,
// because JSON has no bigint). TODO(core): import serializePin/parsePin from
// `@changed-hands/core` once feat/core-guard is merged; these mirror them exactly.
import { normalize } from 'viem/ens';
import type { Hex, Pin } from '@changed-hands/core';

export const PINS_KEY = 'changedhands.pins';

export interface PinJson {
  name: string;
  owner: Hex;
  resolvedAddress: Hex;
  version: string;
  pinnedAt: number;
}

/** Raw map as stored; values are kept as-is so a bad entry never destroys good ones. */
export type PinMap = Record<string, unknown>;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** ENSIP-15 normalised pin key. Throws on names that cannot be normalised. */
export function pinKey(name: string): string {
  return normalize(name.trim());
}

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

/** Parse one stored pin; throws on anything malformed (same rules as core's parsePin). */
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
  return { name: r.name, owner: r.owner as Hex, resolvedAddress: r.resolvedAddress as Hex, version, pinnedAt: r.pinnedAt };
}

/** Decode the text record. Missing, empty or corrupt (not a JSON object) → empty map. */
export function decodePinMap(text: string | null | undefined): PinMap {
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return parsed as PinMap;
  } catch {
    return {};
  }
}

/** The pin for `name`, or null if absent or malformed. The map key is authoritative for the name. */
export function pinFromMap(map: PinMap, name: string): Pin | null {
  const key = pinKey(name);
  const entry = map[key];
  if (typeof entry !== 'object' || entry === null) return null;
  try {
    const pin = parsePin({ ...(entry as Record<string, unknown>), name: key });
    return pin;
  } catch {
    return null;
  }
}

/** A new map with `pin` set under its normalised name; other entries are untouched. */
export function withPin(map: PinMap, pin: Pin): PinMap {
  const key = pinKey(pin.name);
  return { ...map, [key]: serializePin({ ...pin, name: key }) };
}

export function encodePinMap(map: PinMap): string {
  return JSON.stringify(map);
}
