import { describe, expect, it } from 'vitest';
import { decide, formatAgo, normalizeName, sameAddress, shortAddress, tryNormalizeName } from '../src/decide';
import type { Hex } from '../src/types';
import { ALICE, ALICE_HOT, BOB, NOW, pinOf, snapshot } from './helpers';

const ZERO = '0x0000000000000000000000000000000000000000' as Hex;

describe('decide: each rule', () => {
  it('refuses UNREGISTERED when there is no owner', () => {
    const d = decide(pinOf(), snapshot({ owner: null }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'UNREGISTERED' });
    expect(d.reason).toBe('alice.demo.eth is not registered, so there is no owner to pay');
  });

  it('treats the zero address as unregistered', () => {
    expect(decide(null, snapshot({ owner: ZERO }), NOW)).toMatchObject({ kind: 'refuse', code: 'UNREGISTERED' });
  });

  it('refuses EXPIRED when expiresAt is in the past', () => {
    const d = decide(pinOf(), snapshot({ expiresAt: NOW - 120 }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'EXPIRED' });
    expect(d.reason).toBe('alice.demo.eth expired 2 minutes ago, so anyone can re-register it');
  });

  it('refuses EXPIRED at the exact expiry second (expiresAt <= now)', () => {
    const d = decide(pinOf(), snapshot({ expiresAt: NOW }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'EXPIRED' });
    expect(d.reason).toBe('alice.demo.eth expired just now, so anyone can re-register it');
  });

  it('does not treat expiresAt = 0 (unknown) as expired', () => {
    expect(decide(pinOf(), snapshot({ expiresAt: 0 }), NOW).kind).toBe('pay');
  });

  it('pays one second before expiry', () => {
    expect(decide(pinOf(), snapshot({ expiresAt: NOW + 1 }), NOW).kind).toBe('pay');
  });

  it('refuses NO_ADDRESS when the name does not resolve', () => {
    const d = decide(pinOf(), snapshot({ resolvedAddress: null }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'NO_ADDRESS' });
    expect(d.reason).toBe('alice.demo.eth does not resolve to an address, so there is nowhere to pay');
  });

  it('treats a zero resolved address as no address', () => {
    expect(decide(null, snapshot({ resolvedAddress: ZERO }), NOW)).toMatchObject({ kind: 'refuse', code: 'NO_ADDRESS' });
  });

  it('pins on the first payment', () => {
    const d = decide(null, snapshot(), NOW);
    expect(d.kind).toBe('pin');
    expect(d.reason).toBe('First payment to alice.demo.eth: pinning owner 0xa11c…0001 at version 1');
  });

  it('refuses VERSION_CHANGED when the name was re-registered', () => {
    const d = decide(pinOf(), snapshot({ owner: BOB, resolvedAddress: BOB, version: 2n }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
    expect(d.reason).toBe('alice.demo.eth changed hands: re-registered (version 1 → 2)');
  });

  it('refuses VERSION_CHANGED even when the same owner re-registered it', () => {
    expect(decide(pinOf(), snapshot({ version: 2n }), NOW)).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
  });

  it('warns on a transfer: same version, new owner', () => {
    const d = decide(pinOf(), snapshot({ owner: BOB, resolvedAddress: BOB }), NOW);
    expect(d.kind).toBe('warn');
    expect(d.reason).toBe(
      'alice.demo.eth was transferred to a new owner (0xa11c…0001 → 0xb0b0…0003) at the same version: confirm before paying',
    );
  });

  it('pays when version and owner match', () => {
    const d = decide(pinOf(), snapshot(), NOW);
    expect(d.kind).toBe('pay');
    expect(d.reason).toBe('alice.demo.eth has the same owner and version as pinned');
  });

  it('pays on address rotation with the same version and owner', () => {
    const d = decide(pinOf(), snapshot({ resolvedAddress: ALICE_HOT }), NOW);
    expect(d.kind).toBe('pay');
    expect(d.reason).toContain('rotated its address to 0xa11c…0002');
  });
});

describe('decide: rule order', () => {
  it('UNREGISTERED beats EXPIRED, NO_ADDRESS and VERSION_CHANGED', () => {
    const d = decide(pinOf(), snapshot({ owner: null, resolvedAddress: null, expiresAt: NOW - 1, version: 9n }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'UNREGISTERED' });
  });

  it('EXPIRED beats VERSION_CHANGED (an expired, re-versioned name reports EXPIRED)', () => {
    const d = decide(pinOf(), snapshot({ owner: BOB, resolvedAddress: BOB, version: 2n, expiresAt: NOW - 60 }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'EXPIRED' });
  });

  it('EXPIRED beats NO_ADDRESS', () => {
    const d = decide(pinOf(), snapshot({ resolvedAddress: null, expiresAt: NOW - 60 }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'EXPIRED' });
  });

  it('NO_ADDRESS beats pinning a fresh name', () => {
    expect(decide(null, snapshot({ resolvedAddress: null }), NOW)).toMatchObject({ kind: 'refuse', code: 'NO_ADDRESS' });
  });

  it('NO_ADDRESS beats VERSION_CHANGED', () => {
    const d = decide(pinOf(), snapshot({ resolvedAddress: null, version: 2n }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'NO_ADDRESS' });
  });

  it('VERSION_CHANGED beats an owner change (a re-registration is not a transfer)', () => {
    const d = decide(pinOf(), snapshot({ owner: BOB, version: 2n }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'VERSION_CHANGED' });
  });
});

describe('decide: normalisation', () => {
  it('compares owners case-insensitively (checksummed vs lowercase)', () => {
    const checksummed = '0xA11CE00000000000000000000000000000000001' as Hex;
    expect(decide(pinOf({ owner: checksummed }), snapshot(), NOW).kind).toBe('pay');
    expect(decide(pinOf(), snapshot({ owner: checksummed }), NOW).kind).toBe('pay');
  });

  it('does not count a case-only difference in resolved address as a rotation', () => {
    const d = decide(pinOf(), snapshot({ resolvedAddress: '0xA11CE00000000000000000000000000000000001' as Hex }), NOW);
    expect(d.reason).toBe('alice.demo.eth has the same owner and version as pinned');
  });

  it('refuses INVALID_NAME for a snapshot name that is not ENSIP-15 normalised', () => {
    const d = decide(pinOf(), snapshot({ name: '  Alice.Demo.ETH ', version: 2n }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
    expect(d.reason).toBe('"  Alice.Demo.ETH " is not a normalised ENS name, so it cannot be checked');
  });

  it('refuses INVALID_NAME for a fullwidth look-alike snapshot name', () => {
    expect(decide(null, snapshot({ name: 'ａlice.demo.eth' }), NOW)).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
  });

  it('refuses INVALID_NAME for a name ENSIP-15 rejects', () => {
    expect(decide(null, snapshot({ name: 'al ice.demo.eth' }), NOW)).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
  });

  it('refuses INVALID_NAME when the pin belongs to another name', () => {
    const d = decide(pinOf({ name: 'bob.demo.eth' }), snapshot(), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
    expect(d.reason).toBe('The pin is for "bob.demo.eth", not alice.demo.eth, so it cannot be used to check this payment');
  });

  it('INVALID_NAME beats every other rule', () => {
    const d = decide(pinOf(), snapshot({ name: 'ALICE.demo.eth', owner: null, expiresAt: NOW - 1 }), NOW);
    expect(d).toMatchObject({ kind: 'refuse', code: 'INVALID_NAME' });
  });

  it('is pure: the same inputs give the same decision', () => {
    const pin = pinOf();
    const now = snapshot({ version: 2n });
    expect(decide(pin, now, NOW)).toEqual(decide(pin, now, NOW));
    expect(pin).toEqual(pinOf());
    expect(now).toEqual(snapshot({ version: 2n }));
  });
});

describe('helpers', () => {
  it('formatAgo', () => {
    expect(formatAgo(-5)).toBe('just now');
    expect(formatAgo(0)).toBe('just now');
    expect(formatAgo(1)).toBe('1 second ago');
    expect(formatAgo(59)).toBe('59 seconds ago');
    expect(formatAgo(60)).toBe('1 minute ago');
    expect(formatAgo(125)).toBe('2 minutes ago');
    expect(formatAgo(3600)).toBe('1 hour ago');
    expect(formatAgo(7199)).toBe('1 hour ago');
    expect(formatAgo(86400)).toBe('1 day ago');
    expect(formatAgo(3 * 86400 + 5)).toBe('3 days ago');
    expect(formatAgo(Number.NaN)).toBe('just now');
  });

  it('normalizeName is ENSIP-15 (fullwidth and case fold to the same name) and throws on invalid names', () => {
    expect(normalizeName('ａlice.demo.eth')).toBe('alice.demo.eth');
    expect(normalizeName('ＡLICE.Demo.ETH')).toBe('alice.demo.eth');
    expect(() => normalizeName('al ice.eth')).toThrow();
    expect(() => normalizeName('   ')).toThrow('empty');
    expect(tryNormalizeName('al ice.eth')).toBeNull();
    expect(tryNormalizeName('')).toBeNull();
    expect(tryNormalizeName(' Alice.eth ')).toBe('alice.eth');
  });

  it('normalizeName, sameAddress, shortAddress', () => {
    expect(normalizeName('  Alice.Demo.ETH\n')).toBe('alice.demo.eth');
    expect(sameAddress(ALICE, ALICE.toUpperCase().replace('0X', '0x'))).toBe(true);
    expect(sameAddress(ALICE, BOB)).toBe(false);
    expect(sameAddress(null, ALICE)).toBe(false);
    expect(sameAddress(undefined, undefined)).toBe(false);
    expect(shortAddress(ALICE)).toBe('0xa11c…0001');
    expect(shortAddress('0x1234')).toBe('0x1234');
  });
});
