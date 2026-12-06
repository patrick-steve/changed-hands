// The `changedhands.pins` text record: ONE JSON map of normalised name → pin.
// Pure encode/decode, no I/O.
//
// Why one record: PermissionedResolver roles are scoped per (resolver, key), not
// per name (spike.md A4), so a key per payee would need an owner tx per pin.
//
// Each entry is core's PinJson (serializePin / parsePin from @changed-hands/core:
// version as a decimal string, because JSON has no bigint).
import { normalize } from 'viem/ens';
import { parsePin, serializePin, type Pin } from '@changed-hands/core';

export const PINS_KEY = 'changedhands.pins';

/** Raw map as stored; values are kept as-is so a bad entry never destroys good ones. */
export type PinMap = Record<string, unknown>;

/** ENSIP-15 normalised pin key. Throws on names that cannot be normalised. */
export function pinKey(name: string): string {
  return normalize(name.trim());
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
    return parsePin({ ...(entry as Record<string, unknown>), name: key });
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
