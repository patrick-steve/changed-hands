import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCache,
  getVerdict,
  InvalidNameError,
  MainnetError,
  NameNotFoundError,
  parseEthName,
  UnsupportedNameError,
  UpstreamError,
} from '../src/index';
import { recorded, stubFetchWithFixtures } from './replay';

const caseOf = (k: string) => recorded.cases[k];

beforeEach(() => clearCache());
afterEach(() => vi.unstubAllGlobals());

describe('parseEthName', () => {
  it('normalises case and whitespace', () => {
    expect(parseEthName('  MuTe.ETH ')).toEqual({ name: 'mute.eth', label: 'mute' });
  });
  it.each(['', '   ', 'bad name.eth', 'a..eth'])('rejects %j as invalid', (n) => {
    expect(() => parseEthName(n)).toThrow(InvalidNameError);
  });
  it.each(['foo.com', 'sub.mute.eth', 'eth', 'mute'])('rejects %j as unsupported', (n) => {
    expect(() => parseEthName(n)).toThrow(UnsupportedNameError);
  });
});

describe('getVerdict (recorded mainnet responses)', () => {
  it('mute.eth: re-registered by a new owner, previous owner = last holder of the ENSv1 token', async () => {
    const { misses } = stubFetchWithFixtures();
    const v = await getVerdict(recorded.names.muteStory);
    expect(v).toEqual(caseOf('muteStory').ok);
    expect(v).toMatchObject({
      changedHands: true,
      previousOwner: '0x0C8bdC6A21A2b98F4f7C6958BE1b128Df1aa3c5B', // not the stale v1 registry owner 0x86A4…6688
      newOwner: '0x37B60408501068E81248084534eb640fA742B86f',
      reRegisteredTx: '0x3dfc78d71f23719ed69d69bc05165d89de90effb6987fc9eab9dcef7a37e115c',
      premiumEth: '0',
    });
    expect(misses).toEqual([]);
  });

  it('reports a premium paid in USDC as ETH', async () => {
    const { misses } = stubFetchWithFixtures();
    const v = await getVerdict(recorded.names.premium);
    expect(v).toEqual(caseOf('premium').ok);
    expect(v.changedHands).toBe(true);
    expect(Number(v.premiumEth)).toBeGreaterThan(0);
    expect(misses).toEqual([]);
  });

  it('a first-ever registration has not changed hands', async () => {
    const { misses } = stubFetchWithFixtures();
    const v = await getVerdict(recorded.names.firstRegistration);
    expect(v).toEqual(caseOf('firstRegistration').ok);
    expect(v.changedHands).toBe(false);
    expect(v.previousOwner).toBeUndefined();
    expect(misses).toEqual([]);
  });

  it('a name with no ENSv1 or ENSv2 history is NameNotFoundError', async () => {
    stubFetchWithFixtures();
    await expect(getVerdict(recorded.names.unknown)).rejects.toBeInstanceOf(NameNotFoundError);
  });

  it('typed errors share the MainnetError base with a stable code', async () => {
    stubFetchWithFixtures();
    await expect(getVerdict('foo.com')).rejects.toMatchObject({ code: 'UNSUPPORTED_NAME' });
    await expect(getVerdict('foo.com')).rejects.toBeInstanceOf(MainnetError);
  });

  it('serves repeat calls from the TTL cache without new requests', async () => {
    const { fn } = stubFetchWithFixtures();
    await getVerdict('mute.eth');
    const after = fn.mock.calls.length;
    await getVerdict('MUTE.eth');
    expect(fn.mock.calls.length).toBe(after);
  });

  it('shares one in-flight lookup between concurrent callers', async () => {
    const { fn } = stubFetchWithFixtures();
    await Promise.all([getVerdict('mute.eth'), getVerdict('mute.eth'), getVerdict('mute.eth')]);
    const single = fn.mock.calls.length;
    clearCache();
    fn.mockClear();
    await getVerdict('mute.eth');
    expect(single).toBe(fn.mock.calls.length);
  });
});

describe('resilience', () => {
  it('retries a failed Blockscout request once', async () => {
    const stub = stubFetchWithFixtures();
    const real = stub.fn.getMockImplementation()!;
    let failed = false;
    stub.fn.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!failed && url.includes('/transfers')) {
        failed = true;
        return new Response('boom', { status: 503 });
      }
      return real(input, init);
    });
    const v = await getVerdict('mute.eth');
    expect(failed).toBe(true);
    expect(v.changedHands).toBe(true);
  });

  it('surfaces UpstreamError (with the API key redacted) when the retry also fails', async () => {
    vi.stubEnv('BLOCKSCOUT_API_KEY', 'secret-key');
    const stub = stubFetchWithFixtures();
    const real = stub.fn.getMockImplementation()!;
    stub.fn.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/transfers')) return new Response('down', { status: 503 });
      return real(input, init);
    });
    const err = await getVerdict('mute.eth').catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect(String(err.message)).not.toContain('secret-key');
    vi.unstubAllEnvs();
  });

  it('does not cache failures', async () => {
    const stub = stubFetchWithFixtures();
    const real = stub.fn.getMockImplementation()!;
    stub.fn.mockImplementation(async () => new Response('down', { status: 500 }));
    await expect(getVerdict('mute.eth')).rejects.toBeInstanceOf(Error);
    stub.fn.mockImplementation(real);
    await expect(getVerdict('mute.eth')).resolves.toMatchObject({ changedHands: true });
  });
});
