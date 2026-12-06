import { describe, expect, it } from 'vitest';
import type { Pin } from '@changed-hands/core';
import {
  decodePinMap,
  encodePinMap,
  parsePin,
  pinFromMap,
  pinKey,
  serializePin,
  withPin,
} from '../src/pin-json';

const pin: Pin = {
  name: 'alice-7k2q.changedhands-demo.eth',
  owner: '0x000000000000000000000000000000000000a11c',
  resolvedAddress: '0x000000000000000000000000000000000000a11c',
  version: 0n,
  pinnedAt: 1_765_000_000,
};

describe('pin JSON (matches core serializePin/parsePin)', () => {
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

  it('missing, empty or corrupt records decode to an empty map (get → null)', () => {
    for (const t of [null, undefined, '', 'not json', '[1,2]', '"str"', 'null', '{"a":']) {
      expect(decodePinMap(t)).toEqual({});
      expect(pinFromMap(decodePinMap(t), pin.name)).toBeNull();
    }
  });

  it('a corrupt entry yields null for that name only and survives a put of another name', () => {
    const map = { 'bad.eth': { owner: 'nope' }, [pin.name]: serializePin(pin) };
    expect(pinFromMap(map, 'bad.eth')).toBeNull();
    expect(pinFromMap(map, pin.name)).toEqual(pin);
    const next = withPin(map, { ...pin, name: 'bob.eth', version: 3n });
    expect(next['bad.eth']).toEqual({ owner: 'nope' });
    expect(pinFromMap(next, 'bob.eth')?.version).toBe(3n);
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
