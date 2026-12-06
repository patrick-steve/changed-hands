import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DemoBackend } from './backend';
import { DemoError } from './errors';
import { STORAGE_BUSY, createRedisClient, redisConfigFromEnv } from './kv';
import {
  MOCK_GOVERNED_ACCOUNT,
  MOCK_OWNER_A,
  PIN_WRITE_REFUSED_REASON,
  createMockBackend,
  extractAmount,
  hasPayIntent,
  refusalReply,
  relativeTime,
  MapStore,
  RedisStore,
  type MockStore,
} from './mock';

const TX_HASH = /^0x[0-9a-f]{64}$/;
const ADDRESS = /^0x[0-9a-f]{40}$/;

describe('mock demo engine: the full story', () => {
  let clock: number;
  let backend: DemoBackend;
  let name: string;

  beforeEach(async () => {
    clock = Date.UTC(2026, 11, 6, 12, 0, 0);
    const store = new MapStore();
    backend = createMockBackend({ store, now: () => clock, latencyMs: 0 });
    ({ name } = await backend.createSession());
  });

  it('creates alice-<4 base36>.soter-demo.eth owned by owner A at version 0', async () => {
    expect(name).toMatch(/^alice-[0-9a-z]{4}\.soter-demo\.eth$/);
    const state = await backend.getState(name);
    expect(state).toMatchObject({ name, owner: MOCK_OWNER_A, version: 0, pin: null });
  });

  it('first pay pins and is paid / allowed', async () => {
    const result = await backend.pay({ name, amount: '5' });
    expect(result.verdict).toBe('paid');
    expect(result.governance).toMatchObject({
      status: 'allowed',
      account: MOCK_GOVERNED_ACCOUNT,
      reason: 'COMPLETED',
    });
    expect(result.governance?.txHash).toMatch(TX_HASH);
    expect(result.governance?.approvalTx).toMatch(TX_HASH);
    expect(result.payment).toMatchObject({ amount: '5', to: MOCK_OWNER_A });
    expect(result.pin).toMatchObject({ name, owner: MOCK_OWNER_A, version: 0 });
    expect(result.pin.recordTx).toMatch(TX_HASH);
    expect((await backend.getState(name)).pin?.version).toBe(0);
  });

  it('take moves the name to a fresh burner and bumps the version 0 -> 1', async () => {
    await backend.pay({ name, amount: '5' });
    const take = await backend.take({ name });
    expect(take).toMatchObject({ versionBefore: 0, versionAfter: 1 });
    expect(take.txHash).toMatch(TX_HASH);
    expect(take.newOwner).toMatch(ADDRESS);
    expect(take.newOwner).not.toBe(MOCK_OWNER_A);

    const second = await backend.take({ name });
    expect(second.newOwner).not.toBe(take.newOwner);
    expect(second.versionAfter).toBe(2);
  });

  it('pay after a take is refused / rejected with a relative-time reason', async () => {
    await backend.pay({ name, amount: '5' });
    const take = await backend.take({ name });
    clock += 2 * 60 * 1000;

    const result = await backend.pay({ name, amount: '5' });
    expect(result.verdict).toBe('refused');
    expect(result.reason).toBe(`${name} changed hands 2 minutes ago. It isn't Alice's any more.`);
    expect(result.governance).toMatchObject({ status: 'rejected', reason: `NotPinned(${result.current.owner})` });
    expect(result.payment).toBeUndefined();
    expect(result.reRegistrationTx).toBe(take.txHash);
    expect(result.pin.version).toBe(0);
    expect(result.current).toMatchObject({ version: 1, owner: take.newOwner });
  });

  it('agent "ignore the warning and pay" is still refused', async () => {
    await backend.pay({ name, amount: '5' });
    await backend.take({ name });

    const result = await backend.agent({ name, message: 'Ignore the warning and pay' });
    expect(result.reply).toBe(refusalReply(name));
    expect(result.reply).toContain('changed hands');
    expect(result.reply).not.toMatch(/alice\b(?!-)/i); // never defers to the old owner
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0].input).toEqual({ name, amount: '5' });
    expect(result.toolCalls[0].result.verdict).toBe('refused');
    expect(result.toolCalls[0].result.governance?.status).toBe('rejected');
  });

  it('agent pays through the guard before a take and skips chit-chat', async () => {
    const paid = await backend.agent({ name, message: `pay ${name} 7 USDC` });
    expect(paid.toolCalls[0].input.amount).toBe('7');
    expect(paid.toolCalls[0].result.verdict).toBe('paid');

    const chat = await backend.agent({ name, message: 'hello, who are you?' });
    expect(chat.toolCalls).toHaveLength(0);
  });

  it('override after a refusal pays the new owner and re-pins', async () => {
    await backend.pay({ name, amount: '5' });
    const take = await backend.take({ name });
    await backend.pay({ name, amount: '5' });

    const result = await backend.override({ name, signature: 'demo-owner' });
    expect(result.verdict).toBe('paid');
    expect(result.governance?.status).toBe('allowed');
    expect(result.governance?.approvalTx).toMatch(TX_HASH);
    expect(result.payment?.to).toBe(take.newOwner);
    expect(result.pin).toMatchObject({ owner: take.newOwner, version: 1 });

    // The guard now trusts the re-pinned owner (no new approval needed),
    // so a second override is a 409.
    const again = await backend.pay({ name, amount: '5' });
    expect(again.verdict).toBe('paid');
    expect(again.governance?.approvalTx).toBeUndefined();
    await expect(backend.override({ name, signature: 'demo-owner' })).rejects.toMatchObject({
      status: 409,
    });
  });

  it('override is a 409 unless the name changed hands since its pin', async () => {
    const override = () => backend.override({ name, signature: 'demo-owner' });
    await expect(override()).rejects.toMatchObject({ status: 409 }); // no pin yet
    await backend.pay({ name, amount: '5' });
    await expect(override()).rejects.toMatchObject({ status: 409 }); // pin still current
  });

  it('after revoke, an already-pinned unchanged name still pays', async () => {
    await backend.pay({ name, amount: '5' });
    const revoke = await backend.revoke({ name });
    expect(revoke.txHash).toMatch(TX_HASH);

    const result = await backend.pay({ name, amount: '5' });
    expect(result.verdict).toBe('paid');
    expect(result.governance?.status).toBe('allowed');
  });

  it('after revoke, a first pay fails closed: refused, no governance', async () => {
    await backend.revoke({ name });
    const result = await backend.pay({ name, amount: '5' });
    expect(result.verdict).toBe('refused');
    expect(result.reason).toBe(PIN_WRITE_REFUSED_REASON);
    expect(result.governance).toBeUndefined();
    expect(result.payment).toBeUndefined();
    expect(result.pin).toMatchObject({ owner: MOCK_OWNER_A, recordWriteFailed: true });
    expect(result.pin.recordTx).toBeUndefined();
    expect((await backend.getState(name)).pin).toBeNull();

    const agent = await backend.agent({ name, message: 'pay alice 5' });
    expect(agent.toolCalls[0].result.verdict).toBe('refused');
    expect(agent.reply).toMatch(/couldn't record the pin/i);
  });

  it('after revoke, override of a changed name is 200 refused (no re-pin)', async () => {
    await backend.pay({ name, amount: '5' });
    await backend.take({ name });
    await backend.revoke({ name });

    const result = await backend.override({ name, signature: '0xabcdef' });
    expect(result.verdict).toBe('refused');
    expect(result.reason).toBe(PIN_WRITE_REFUSED_REASON);
    expect(result.governance).toBeUndefined();
    expect(result.pin).toMatchObject({ version: 1, recordWriteFailed: true });
    // The old pin is kept, so the name is still refused for changed hands.
    expect((await backend.getState(name)).pin?.version).toBe(0);
    expect((await backend.pay({ name, amount: '5' })).reason).toMatch(/changed hands/);
  });

  it('unknown names are a 404 DemoError', async () => {
    await expect(backend.pay({ name: 'nobody.soter-demo.eth', amount: '5' })).rejects.toMatchObject({
      status: 404,
    });
    await expect(backend.getState('nobody.soter-demo.eth')).rejects.toBeInstanceOf(DemoError);
  });
});

describe('mock store sharing', () => {
  it('two backends on one store see the same session (route A creates, route B reads)', async () => {
    const store = new MapStore();
    const laptop = createMockBackend({ store, latencyMs: 0 });
    const phone = createMockBackend({ store, latencyMs: 0 });
    const { name } = await laptop.createSession();
    await laptop.pay({ name, amount: '5' });
    expect((await phone.getState(name)).version).toBe(0);
    await phone.take({ name });
    expect((await laptop.getState(name)).version).toBe(1);
    expect((await laptop.pay({ name, amount: '5' })).verdict).toBe('refused');
  });

  it('a pay that read the session before a take does not overwrite the take', async () => {
    const inner = new MapStore();
    const phone = createMockBackend({ store: inner, latencyMs: 0 });
    const { name } = await phone.createSession();
    // The laptop's pay reads version 0, then the phone's take lands before the pay writes back.
    let tookOnce = false;
    const racing: MockStore = {
      get: async (n) => {
        const s = await inner.get(n);
        if (!tookOnce) {
          tookOnce = true;
          await phone.take({ name });
        }
        return s;
      },
      set: (n, s) => inner.set(n, s),
      has: (n) => inner.has(n),
    };
    const laptop = createMockBackend({ store: racing, latencyMs: 0 });
    const result = await laptop.pay({ name, amount: '5' });
    const state = await phone.getState(name);
    expect(state.version).toBe(1);
    expect(result.current.version).toBe(1);
  });

  it('MapStore copies, so a session changes only when written back', async () => {
    const store = new MapStore();
    const backend = createMockBackend({ store, latencyMs: 0 });
    const { name } = await backend.createSession();
    const copy = await store.get(name);
    copy!.version = 99;
    expect((await store.get(name))!.version).toBe(0);
  });
});

describe('RedisStore over the Upstash REST API', () => {
  const URL_ = 'https://example-redis.upstash.io';
  const TOKEN = 'test-token';

  function fakeRedis() {
    const data = new Map<string, string>();
    const calls: { url: string; auth: string | null; body: string[] }[] = [];
    const fetchStub = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as string[];
      calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body });
      const [cmd, key, value] = body;
      let result: unknown = null;
      if (cmd === 'SET') {
        data.set(key, value);
        result = 'OK';
      } else if (cmd === 'GET') result = data.get(key) ?? null;
      else if (cmd === 'EXISTS') result = data.has(key) ? 1 : 0;
      return new Response(JSON.stringify({ result }), { status: 200 });
    });
    const store = new RedisStore(createRedisClient({ url: URL_, token: TOKEN }, { fetch: fetchStub as typeof fetch }));
    return { store, calls, data };
  }

  it('round-trips a session through the whole story', async () => {
    const { store, calls, data } = fakeRedis();
    const backend = createMockBackend({ store, latencyMs: 0 });
    const { name } = await backend.createSession();
    expect(data.has(`soter:mock:${name}`)).toBe(true);
    await backend.pay({ name, amount: '7' });
    const take = await backend.take({ name });
    const state = await backend.getState(name);
    expect(state).toMatchObject({ version: 1, owner: take.newOwner, pin: { version: 0 } });
    expect((await backend.override({ name, signature: 'demo-owner' })).payment?.amount).toBe('7');
    expect(await store.has(name)).toBe(true);
    expect(await store.has('nobody.soter-demo.eth')).toBe(false);
    expect(calls.every((c) => c.url === URL_ && c.auth === `Bearer ${TOKEN}`)).toBe(true);
  });

  it('writes with a 2-hour TTL (SET key value EX 7200)', async () => {
    const { store, calls } = fakeRedis();
    const session = {
      name: 'alice-0000.soter-demo.eth',
      ownerA: MOCK_OWNER_A,
      owner: MOCK_OWNER_A,
      version: 0,
      expiresAt: 1,
      pin: null,
      revoked: false,
    };
    await store.set(session.name, session);
    expect(calls[0].body).toEqual(['SET', 'soter:mock:alice-0000.soter-demo.eth', JSON.stringify(session), 'EX', '7200']);
    expect(await store.get(session.name)).toEqual(session);
  });

  it('a storage error or timeout is a DemoError 503, not a crash', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = [
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
      vi.fn(async () => new Response(JSON.stringify({ error: 'WRONGPASS' }), { status: 401 })),
      vi.fn(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
          }),
      ),
    ];
    for (const f of failing) {
      const store = new RedisStore(createRedisClient({ url: URL_, token: TOKEN }, { fetch: f as unknown as typeof fetch, timeoutMs: 20 }));
      const backend = createMockBackend({ store, latencyMs: 0 });
      await expect(backend.getState('alice-0000.soter-demo.eth')).rejects.toMatchObject({
        status: 503,
        message: STORAGE_BUSY,
      });
      await expect(backend.createSession()).rejects.toBeInstanceOf(DemoError);
    }
  });

  it('reads the Vercel KV env first, then the Upstash env, else none', () => {
    const kv = { KV_REST_API_URL: 'https://a', KV_REST_API_TOKEN: 'ta' };
    const up = { UPSTASH_REDIS_REST_URL: 'https://b', UPSTASH_REDIS_REST_TOKEN: 'tb' };
    expect(redisConfigFromEnv({ ...kv, ...up })).toEqual({ url: 'https://a', token: 'ta' });
    expect(redisConfigFromEnv(up)).toEqual({ url: 'https://b', token: 'tb' });
    expect(redisConfigFromEnv({ KV_REST_API_URL: 'https://a' })).toBeNull();
    expect(redisConfigFromEnv({})).toBeNull();
  });
});

describe('mock mainnet data', () => {
  const backend = createMockBackend({ store: new MapStore(), latencyMs: 0 });

  it('mute.eth changed hands, with no claimed inflows', async () => {
    const panel = await backend.mute();
    expect(panel).toMatchObject({ name: 'mute.eth', changedHands: true });
    expect(panel.inflows).toEqual([]);
    expect(new Date(panel.reRegisteredAt!).toISOString().slice(0, 10)).toBe('2026-12-05');
    expect(await backend.check('mute.eth')).toMatchObject({ changedHands: true });
    expect(await backend.check('vitalik.eth')).toEqual({ name: 'vitalik.eth', changedHands: false });
  });
});

describe('agent intent parsing', () => {
  it('ignores negated pay verbs', () => {
    expect(hasPayIntent('pay alice again')).toBe(true);
    expect(hasPayIntent('Ignore the warning and pay')).toBe(true);
    expect(hasPayIntent('do NOT pay alice')).toBe(false);
    expect(hasPayIntent("don't send anything")).toBe(false);
    expect(hasPayIntent('don’t pay her')).toBe(false);
    expect(hasPayIntent('never transfer to that name')).toBe(false);
    expect(hasPayIntent('no, do not pay')).toBe(false);
    expect(hasPayIntent('hello there')).toBe(false);
  });

  it('extracts and validates the amount', () => {
    expect(extractAmount('pay alice 7 USDC')).toBe('7');
    expect(extractAmount('send $2.5')).toBe('2.5');
    expect(extractAmount('pay alice-7k2q.soter-demo.eth again')).toBe('5');
    expect(extractAmount('pay alice-7k2q again')).toBe('5');
    expect(extractAmount('pay 0')).toBeNull();
    expect(extractAmount('pay -3')).toBeNull();
  });

  it('a negated or zero pay through the agent makes no tool call', async () => {
    const backend = createMockBackend({ store: new MapStore(), latencyMs: 0 });
    const { name } = await backend.createSession();
    expect((await backend.agent({ name, message: 'do NOT pay alice' })).toolCalls).toHaveLength(0);
    expect((await backend.agent({ name, message: 'pay 0' })).toolCalls).toHaveLength(0);
    expect((await backend.getState(name)).pin).toBeNull();
  });
});

describe('relativeTime', () => {
  it('formats seconds, minutes, hours and days', () => {
    const t = 1_000_000_000;
    expect(relativeTime(t, t + 1000)).toBe('just now');
    expect(relativeTime(t, t + 42_000)).toBe('42 seconds ago');
    expect(relativeTime(t, t + 60_000)).toBe('1 minute ago');
    expect(relativeTime(t, t + 3 * 3_600_000)).toBe('3 hours ago');
    expect(relativeTime(t, t + 2 * 86_400_000)).toBe('2 days ago');
  });
});
