import { afterEach, describe, expect, it, vi } from 'vitest';

import { POST as agentRoute } from '@/app/api/agent/route';
import { POST as payRoute } from '@/app/api/pay/route';
import { POST as sessionRoute } from '@/app/api/session/route';
import { GET as stateRoute } from '@/app/api/state/route';

import type { DemoBackend } from '../backend';
import { DemoError } from '../errors';
import { getLiveBackend, guardErrors, redact } from './index';

const post = (path: string, body: unknown) =>
  new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body) });

describe('DEMO_MOCK=0 without live config', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('every demo route answers 503 "Live demo not configured", without x-demo-mock', async () => {
    vi.stubEnv('DEMO_MOCK', '0');
    vi.stubEnv('DEPLOYER_PRIVATE_KEY', '');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const name = 'alice-abcd.changedhands-demo.eth';
    const responses = await Promise.all([
      sessionRoute(post('/api/session', {})),
      payRoute(post('/api/pay', { name, amount: '5' })),
      agentRoute(post('/api/agent', { name, message: 'pay alice' })),
      stateRoute(new Request(`http://localhost/api/state?name=${name}`)),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(503);
      expect(res.headers.get('x-demo-mock')).toBeNull();
      expect(await res.json()).toEqual({ error: 'Live demo not configured' });
    }
    expect(getLiveBackend().kind).toBe('live');
    // The reason is logged server-side only.
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Live demo not configured: DEPLOYER_PRIVATE_KEY is not set'));
  });
});

describe('guardErrors', () => {
  const rpc = 'https://sepolia.example/v3/SECRET_PROJECT_KEY';
  const backend = {
    kind: 'live',
    getState: async () => {
      throw new Error(`HTTP request failed. URL: ${rpc} Details: timeout`);
    },
    pay: async () => {
      throw new DemoError(409, 'kept');
    },
  } as unknown as DemoBackend;

  it('turns raw errors into a 502 and logs them without the RPC URL', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapped = guardErrors(backend, [rpc]);
    await expect(wrapped.getState('x.eth')).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining('SECRET') });
    const logged = error.mock.calls.flat().join(' ');
    expect(logged).toContain('timeout');
    expect(logged).not.toContain('SECRET_PROJECT_KEY');
    await expect(wrapped.pay({ name: 'x.eth', amount: '1' })).rejects.toMatchObject({ status: 409, message: 'kept' });
  });

  it('redact strips any URL', () => {
    expect(redact('see https://rpc.example/abc?key=1 now')).toBe('see [url] now');
  });
});
