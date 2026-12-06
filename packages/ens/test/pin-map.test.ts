import { describe, expect, it } from 'vitest';
import { parsePin, serializePin, type Pin } from '@changed-hands/core';
import { CorruptPinRecordError, decodePinMap, encodePinMap, pinFromMap, pinKey, withPin } from '../src/pin-map';

const pin: Pin = {
  name: 'alice-7k2q.changedhands-demo.eth',
  owner: '0x000000000000000000000000000000000000a11c',
  resolvedAddress: '0x000000000000000000000000000000000000a11c',
  version: 0n,
  pinnedAt: 1_765_000_000,
};

describe("entries are core's PinJson", () => {
  it('stores version as a decimal string and round-trips', () => {
    const json = serializePin({ ...pin, version: 2n ** 40n });
    expect(json.version).toBe('1099511627776');
    expect(parsePin(JSON.stringify(json))).toEqual({ ...pin, version: 2n ** 40n });
  });

  it('rejects malformed entries', () => {
    expect(() => parsePin({ ...serializePin(pin), version: '-1' })).toThrow('invalid version');
    expect(() => parsePin({ ...serializePin(pin), owner: '0x12' })).toThrow('invalid owner');
    expect(() => parsePin({ ...serializePin(pin), pinnedAt: 'soon' })).toThrow('invalid pinnedAt');
  });
});

describe('pin map record', () => {
  it('encode → decode → lookup round-trips, keyed by the normalised name', () => {
    const text = encodePinMap(withPin({}, { ...pin, name: 'Alice-7K2Q.ChangedHands-Demo.ETH' }));
    const map = decodePinMap(text);
    expect(Object.keys(map)).toEqual(['alice-7k2q.changedhands-demo.eth']);
    expect(pinFromMap(map, 'ALICE-7k2q.changedhands-demo.eth')).toEqual(pin);
    expect(JSON.parse(text)['alice-7k2q.changedhands-demo.eth'].version).toBe('0');
  });

  it('a missing or empty record is no pins (get → null)', () => {
    for (const t of [null, undefined, '', '{}']) {
      expect(decodePinMap(t)).toEqual({});
      expect(pinFromMap(decodePinMap(t), pin.name)).toBeNull();
    }
  });

  // Review B2: these used to decode to {} and read as "no pin", so the guard re-pinned
  // whoever owned the name now. They must fail closed.
  it('a non-empty record that is not a JSON object throws CorruptPinRecordError', () => {
    for (const t of ['not json', '[1,2]', '"str"', 'null', '1', '{"a":']) {
      const err = (() => {
        try {
          decodePinMap(t);
        } catch (e) {
          return e;
        }
      })();
      expect(err, t).toBeInstanceOf(CorruptPinRecordError);
      expect((err as CorruptPinRecordError).code).toBe('CORRUPT_PIN_RECORD');
      expect((err as CorruptPinRecordError).pinName).toBeUndefined();
    }
  });

  it('a malformed entry throws for that name; other names still read; a put keeps it untouched', () => {
    const map = { 'bad.eth': { owner: 'nope' }, 'worse.eth': 'str', [pin.name]: serializePin(pin) };
    for (const name of ['bad.eth', 'worse.eth']) {
      expect(() => pinFromMap(map, name)).toThrow(CorruptPinRecordError);
      try {
        pinFromMap(map, name);
      } catch (e) {
        expect((e as CorruptPinRecordError).pinName).toBe(name);
      }
    }
    expect(pinFromMap(map, pin.name)).toEqual(pin);
    expect(pinFromMap(map, 'absent.eth')).toBeNull();
    const next = withPin(map, { ...pin, name: 'bob.eth', version: 3n });
    expect(next['bad.eth']).toEqual({ owner: 'nope' });
    expect(pinFromMap(next, 'bob.eth')?.version).toBe(3n);
  });

  it('an entry set to null or an inherited key is not mistaken for a pin', () => {
    expect(() => pinFromMap({ [pin.name]: null }, pin.name)).toThrow(CorruptPinRecordError);
    expect(pinFromMap({}, 'constructor')).toBeNull();
  });

  it('put overwrites the same name (re-pin after a confirmed transfer)', () => {
    const next = withPin(withPin({}, pin), { ...pin, owner: '0x000000000000000000000000000000000000b04e' });
    expect(Object.keys(next)).toHaveLength(1);
    expect(pinFromMap(next, pin.name)?.owner).toBe('0x000000000000000000000000000000000000b04e');
  });

  it('the map key wins over a name stored inside the entry', () => {
    const map = { 'alice.eth': { ...serializePin(pin), name: 'mallory.eth' } };
    expect(pinFromMap(map, 'alice.eth')?.name).toBe('alice.eth');
  });

  it('pinKey applies ENSIP-15 and throws on invalid names', () => {
    expect(pinKey(' Foo.ETH ')).toBe('foo.eth');
    expect(() => pinKey('a\u0000b.eth')).toThrow();
  });
});
