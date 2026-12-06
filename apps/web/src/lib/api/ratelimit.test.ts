import { afterEach, describe, expect, it, vi } from 'vitest';

import { POST as sessionRoute } from '@/app/api/session/route';

import { clientIp, createLimiter } from './ratelimit';

const status = (fn: () => void): number => {
  try {
    fn();
    return 200;
  } catch (e) {
    return (e as { status: number }).status;
  }
};

describe('createLimiter', () => {
  it('allows the per-IP budget, then 429, and refills over a minute', () => {
    let t = 0;
    const check = createLimiter({ session: [2, 100], take: [1, 1], pay: [1, 1], agent: [1, 1], override: [1, 1], revoke: [1, 1] }, () => t);
    expect([1, 2, 3].map(() => status(() => check('session', '1.1.1.1')))).toEqual([200, 200, 429]);
    expect(status(() => check('session', '2.2.2.2'))).toBe(200); // another visitor is unaffected
    t += 30_000; // half a minute refills one of two tokens
    expect(status(() => check('session', '1.1.1.1'))).toBe(200);
    expect(status(() => check('session', '1.1.1.1'))).toBe(429);
  });

  it('caps a route globally across IPs', () => {
    const check = createLimiter({ session: [5, 3], take: [1, 1], pay: [1, 1], agent: [1, 1], override: [1, 1], revoke: [1, 1] }, () => 0);
    expect(['a', 'b', 'c', 'd'].map((ip) => status(() => check('session', ip)))).toEqual([200, 200, 200, 429]);
  });

  it('reads the client IP from x-forwarded-for', () => {
    const req = new Request('http://x', { headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' } });
    expect(clientIp(req)).toBe('9.9.9.9');
    expect(clientIp(new Request('http://x'))).toBe('unknown');
  });
});

describe('rate limited routes', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('the live session route answers 429 { error } past 5 a minute from one IP', async () => {
    vi.stubEnv('DEMO_MOCK', '0');
    vi.stubEnv('DEPLOYER_PRIVATE_KEY', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const post = () =>
      sessionRoute(new Request('http://localhost/api/session', { method: 'POST', body: '{}', headers: { 'x-forwarded-for': '7.7.7.7' } }));
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await post()).status);
    expect(codes).toEqual([503, 503, 503, 503, 503, 429]);
    expect(await (await post()).json()).toEqual({ error: expect.stringMatching(/Too many requests/) });
  });
});
