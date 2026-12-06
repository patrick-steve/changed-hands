import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guarded, sanitize } from '../src/boundary';
import { cached, clearCache } from '../src/cache';
import { getVerdict, MainnetError, NameNotFoundError, UpstreamError } from '../src/index';
import fixtures from './fixtures/recorded.json';
import { recorded, stubFetchWithFixtures } from './replay';

const keys = Object.keys(fixtures.requests);
const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
const rpcMethod = (init?: RequestInit) => {
  try {
    return (JSON.parse(String(init?.body)) as { method: string }).method;
  } catch {
    return '';
  }
};
const NULL_RESULT = '{"jsonrpc":"2.0","id":1,"result":null}';

beforeEach(() => clearCache());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('migration and same-owner cases', () => {
  it('an ENSv1 name migrated by its owner is not a change of hands', async () => {
    const { misses } = stubFetchWithFixtures();
    const v = await getVerdict(recorded.names.migrated);
    expect(v).toEqual(recorded.cases.migrated.ok);
    expect(v.changedHands).toBe(false);
    expect(v.reRegisteredTx).toBeUndefined();
    expect(misses).toEqual([]);
  });

  it('the same wallet re-registering its own lapsed name is not a change of hands', async () => {
    // mute.eth fixtures, but the ENSv1 token's last holder IS the new owner.
    const holderCall = keys.find((k) => k.toLowerCase().includes('/tokens/0x57f1887a8bf19b14fc0df6fd9b2acc9af147ea85/instances/'))!;
    const newOwner = '0x37B60408501068E81248084534eb640fA742B86f';
    const body = JSON.stringify({ next_page_params: null, items: [{ transaction_hash: '0x' + '0'.repeat(64), timestamp: '2021-10-02T00:00:00.000000Z', from: { hash: '0x' + '1'.repeat(40) }, to: { hash: newOwner }, token: {}, total: { value: '1' } }] });
    const { misses } = stubFetchWithFixtures({ [holderCall]: { status: 200, body } });
    const v = await getVerdict('mute.eth');
    expect(v.changedHands).toBe(false);
    expect(v.previousOwner).toBe(newOwner);
    expect(v.newOwner).toBe(newOwner);
    expect(misses).toEqual([]);
  });
});

describe('receipt retry', () => {
  function nullReceipts(times: number) {
    const stub = stubFetchWithFixtures();
    const real = stub.fn.getMockImplementation()!;
    let seen = 0;
    stub.fn.mockImplementation(async (input, init) => {
      if (rpcMethod(init) === 'eth_getTransactionReceipt' && seen++ < times) return new Response(NULL_RESULT, { status: 200 });
      return real(input, init);
    });
    return () => seen;
  }

  it('retries a null receipt and then succeeds', async () => {
    const seen = nullReceipts(2);
    const v = await getVerdict('mute.eth');
    expect(v.changedHands).toBe(true);
    expect(seen()).toBe(3);
  });

  it('a receipt that stays missing surfaces as UpstreamError, not a raw viem error', async () => {
    nullReceipts(99);
    const err = await getVerdict('mute.eth').catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toBeInstanceOf(MainnetError);
  });
});

describe('package boundary', () => {
  it('turns raw network errors into UpstreamError with env URLs and keys redacted', async () => {
    vi.stubEnv('MAINNET_RPC_URL', 'https://rpc.example.com/v2/SECRETKEY123');
    vi.stubEnv('BLOCKSCOUT_API_KEY', 'bskey-456');
    const stub = stubFetchWithFixtures();
    stub.fn.mockImplementation(async (input) => {
      throw new TypeError(`fetch failed: ${urlOf(input)} https://rpc.example.com/v2/SECRETKEY123 apikey=bskey-456&x=1 apikey=again`);
    });
    const err = await getVerdict('mute.eth').catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err.message).not.toMatch(/SECRETKEY123|bskey-456|apikey=again/);
  });

  it('sanitize redacts every apikey= occurrence', () => {
    expect(sanitize('a?apikey=abc&b apikey=def')).toBe('a?apikey=***&b apikey=***');
  });

  it('enforces an overall deadline', async () => {
    const err = (await guarded(() => new Promise(() => {}), 50).catch((e) => e)) as Error;
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err.message).toBe('timeout');
  });
});

describe('premium pricing', () => {
  it('omits premiumEth (instead of "0") when the ETH price is unavailable, but still returns the verdict', async () => {
    const stats = keys.find((k) => k.endsWith('/api/v2/stats'))!;
    stubFetchWithFixtures({ [stats]: { status: 500, body: '{}' } });
    const v = await getVerdict(recorded.names.premium);
    expect(v.changedHands).toBe(true);
    expect(v).not.toHaveProperty('premiumEth');
  });
});

describe('cache', () => {
  it('remembers unknown names briefly so repeats cost no requests', async () => {
    const { fn } = stubFetchWithFixtures();
    await expect(getVerdict(recorded.names.unknown)).rejects.toBeInstanceOf(NameNotFoundError);
    const after = fn.mock.calls.length;
    await expect(getVerdict(recorded.names.unknown)).rejects.toBeInstanceOf(NameNotFoundError);
    expect(fn.mock.calls.length).toBe(after);
  });

  it('holds at most 500 entries, evicting the oldest', async () => {
    const load = vi.fn(async () => 1);
    for (let i = 0; i < 600; i++) await cached(`k${i}`, load);
    expect(load).toHaveBeenCalledTimes(600);
    await cached('k599', load); // still cached
    expect(load).toHaveBeenCalledTimes(600);
    await cached('k0', load); // evicted
    expect(load).toHaveBeenCalledTimes(601);
  });
});
