import { describe, expect, it } from 'vitest';
import { decide } from '../src/decide';
import { FakeNameReader, FakePayer } from '../src/fakes';
import { Guard } from '../src/guard';
import { parsePin, serializePin, toVersion } from '../src/pin';
import type { Hex, Pin, PinStore } from '../src/types';
import { BOB, NAME, NOW, pinOf, snapshot } from './helpers';

/** A pin store that keeps pins as a JSON text record, like the real ENS store. */
class JsonRecordStore implements PinStore {
  record = '{}';
  async get(name: string): Promise<Pin | null> {
    const map = JSON.parse(this.record) as Record<string, unknown>;
    return map[name] ? parsePin(map[name]) : null;
  }
  async put(pin: Pin): Promise<{ txHash?: Hex }> {
    const map = JSON.parse(this.record) as Record<string, unknown>;
    map[pin.name] = serializePin(pin);
    this.record = JSON.stringify(map);
    return {};
  }
}

describe('serializePin / parsePin', () => {
  it('round-trips through JSON with the version as a decimal string', () => {
    const pin = pinOf({ version: 12345678901234567890n });
    const json = JSON.stringify(serializePin(pin));
    expect(JSON.parse(json).version).toBe('12345678901234567890');
    expect(parsePin(JSON.parse(json))).toEqual(pin);
    expect(parsePin(json)).toEqual(pin);
  });

  it('accepts a numeric version from older records', () => {
    expect(parsePin({ ...serializePin(pinOf()), version: 1 }).version).toBe(1n);
  });

  it('rejects malformed pins', () => {
    const ok = serializePin(pinOf());
    expect(() => parsePin(null)).toThrow('not an object');
    expect(() => parsePin({ ...ok, name: '' })).toThrow('missing name');
    expect(() => parsePin({ ...ok, owner: '0x123' })).toThrow('invalid owner');
    expect(() => parsePin({ ...ok, resolvedAddress: 7 })).toThrow('invalid resolvedAddress');
    expect(() => parsePin({ ...ok, version: '1.5' })).toThrow('invalid version');
    expect(() => parsePin({ ...ok, version: '-1' })).toThrow('invalid version');
    expect(() => parsePin({ ...ok, pinnedAt: 'yesterday' })).toThrow('invalid pinnedAt');
  });

  it('toVersion', () => {
    expect(toVersion(3n)).toBe(3n);
    expect(toVersion(3)).toBe(3n);
    expect(toVersion('3')).toBe(3n);
    expect(toVersion('0x3')).toBeNull();
    expect(toVersion(1.5)).toBeNull();
    expect(toVersion(-1n)).toBeNull();
    expect(toVersion(undefined)).toBeNull();
  });
});

describe('decide: versions compare as bigints', () => {
  it('a pin whose version came back from JSON as a string still matches', () => {
    const pin = { ...pinOf(), version: '1' } as unknown as Pin;
    expect(decide(pin, snapshot(), NOW).kind).toBe('pay');
  });

  it('a pin whose version came back as a number still matches', () => {
    const pin = { ...pinOf(), version: 1 } as unknown as Pin;
    expect(decide(pin, snapshot(), NOW).kind).toBe('pay');
  });

  it('a string version that differs is still VERSION_CHANGED', () => {
    const pin = { ...pinOf(), version: '1' } as unknown as Pin;
    expect(decide(pin, snapshot({ version: 2n }), NOW)).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
  });

  it('an unreadable pinned version fails closed as VERSION_CHANGED', () => {
    const pin = { ...pinOf(), version: 'garbage' } as unknown as Pin;
    expect(decide(pin, snapshot(), NOW)).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
  });
});

describe('Guard over a JSON-record pin store', () => {
  it('pays again after a round-trip, and refuses after a re-registration', async () => {
    const reader = new FakeNameReader([snapshot()]);
    const store = new JsonRecordStore();
    const guard = new Guard({ reader, store, payer: new FakePayer(), clock: () => NOW });
    expect((await guard.safePay(NAME, '5')).verdict).toBe('paid');
    expect((await guard.safePay(NAME, '5')).decision.kind).toBe('pay');
    reader.update(NAME, { owner: BOB, resolvedAddress: BOB, version: 2n });
    expect((await guard.safePay(NAME, '5')).decision).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
  });
});
