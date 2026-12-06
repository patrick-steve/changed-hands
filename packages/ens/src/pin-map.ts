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

/**
 * The pins record (or one entry in it) is there but cannot be read. Fail closed:
 * treating it as "no pin" would let the guard re-pin whoever owns the name now,
 * which is exactly the take-over a pin exists to catch, and a put over it would
 * erase every other pin in the record.
 */
export class CorruptPinRecordError extends Error {
  readonly code = 'CORRUPT_PIN_RECORD';
  constructor(
    message: string,
    /** The pin name whose entry is malformed; absent when the whole record is. */
    readonly pinName?: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'CorruptPinRecordError';
  }
}

/**
 * Decode the text record. Missing or empty ('') means no pins. Anything else
 * that is not a JSON object throws CorruptPinRecordError.
 */
export function decodePinMap(text: string | null | undefined): PinMap {
  if (!text) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new CorruptPinRecordError(`pins record is not valid JSON (${text.length} chars)`, undefined, { cause: e });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new CorruptPinRecordError(`pins record is not a JSON object`);
  }
  return parsed as PinMap;
}

/**
 * The pin for `name`, or null when the map has no entry for it. An entry that is
 * present but malformed throws CorruptPinRecordError. The map key is
 * authoritative for the name.
 */
export function pinFromMap(map: PinMap, name: string): Pin | null {
  const key = pinKey(name);
  if (!Object.hasOwn(map, key)) return null;
  const entry = map[key];
  try {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new Error('not an object');
    return parsePin({ ...(entry as Record<string, unknown>), name: key });
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    throw new CorruptPinRecordError(`pin entry for ${key} is malformed: ${why}`, key, { cause: e });
  }
}

/**
 * A new map with `pin` set under its normalised name; other entries are kept
 * byte for byte, even malformed ones (a put must never destroy another pin).
 */
export function withPin(map: PinMap, pin: Pin): PinMap {
  const key = pinKey(pin.name);
  return { ...map, [key]: serializePin({ ...pin, name: key }) };
}

export function encodePinMap(map: PinMap): string {
  return JSON.stringify(map);
}
