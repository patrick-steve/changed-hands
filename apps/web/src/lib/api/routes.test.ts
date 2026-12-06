import { describe, expect, it } from 'vitest';

import { POST as pay } from '@/app/api/pay/route';
import { POST as override } from '@/app/api/override/route';

import { parseAmount, parseName, parseOverrideRequest } from './validate';

// These requests fail validation before reaching the backend, so they are
// instant even though the shared mock adds artificial latency.
const post = (body: string) =>
  new Request('http://localhost/api/pay', { method: 'POST', body });

describe('route validation', () => {
  it('returns 400 { error } with x-demo-mock on a bad body', async () => {
    const res = await pay(post(JSON.stringify({ name: 'alice-abcd.demo.eth', amount: -1 })));
    expect(res.status).toBe(400);
    expect(res.headers.get('x-demo-mock')).toBe('1');
    expect(await res.json()).toEqual({ error: expect.stringContaining('amount') });
  });

  it('returns 400 on malformed JSON and a bad override signature', async () => {
    expect((await pay(post('{not json'))).status).toBe(400);
    const res = await override(post(JSON.stringify({ name: 'alice-abcd.demo.eth', signature: 'x' })));
    expect(res.status).toBe(400);
  });

  it('parses names, amounts and both signature forms', () => {
    expect(parseName(' Alice-ABCD.demo.eth ')).toBe('alice-abcd.demo.eth');
    expect(() => parseName('alice')).toThrow(/\.eth/);
    expect(parseAmount(5)).toBe('5');
    expect(parseAmount('2.5')).toBe('2.5');
    expect(() => parseAmount('0')).toThrow();
    expect(parseOverrideRequest({ name: 'a.eth', signature: 'demo-owner' }).signature).toBe(
      'demo-owner',
    );
    expect(parseOverrideRequest({ name: 'a.eth', signature: '0xdead' }).signature).toBe('0xdead');
  });
});
