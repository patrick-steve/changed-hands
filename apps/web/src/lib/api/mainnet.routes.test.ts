import { afterEach, describe, expect, it, vi } from 'vitest';

const pkg = vi.hoisted(() => {
  class MainnetError extends Error {}
  class InvalidNameError extends MainnetError {}
  class UnsupportedNameError extends MainnetError {}
  class NameNotFoundError extends MainnetError {}
  class UpstreamError extends MainnetError {}
  return {
    getVerdict: vi.fn(),
    getMutePanel: vi.fn(),
    InvalidNameError,
    UnsupportedNameError,
    NameNotFoundError,
    UpstreamError,
  };
});

vi.mock('@changed-hands/mainnet', () => pkg);

import { GET as check, POST as postCheck } from '@/app/api/check/route';
import { GET as mute } from '@/app/api/mute/route';

const CACHE = 'public, s-maxage=300, stale-while-revalidate=600';
const checkReq = (name: string) =>
  new Request(`http://localhost/api/check?name=${encodeURIComponent(name)}`);

describe('mainnet routes', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('serves live data without x-demo-mock, CDN-cached, even with DEMO_MOCK on', async () => {
    vi.stubEnv('DEMO_MOCK', '1');
    pkg.getVerdict.mockResolvedValue({ name: 'mute.eth', changedHands: true, reRegisteredAt: 10 });
    const res = await check(checkReq('Mute.eth'));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-demo-mock')).toBeNull();
    expect(res.headers.get('cache-control')).toBe(CACHE);
    expect(pkg.getVerdict).toHaveBeenCalledWith('mute.eth');
    expect(await res.json()).toEqual({ name: 'mute.eth', changedHands: true, reRegisteredAt: 10_000 });
  });

  it('serves the mute panel live with the cache header', async () => {
    pkg.getMutePanel.mockResolvedValue({ name: 'mute.eth', changedHands: true, inflows: [] });
    const res = await mute();
    expect(res.headers.get('x-demo-mock')).toBeNull();
    expect(res.headers.get('cache-control')).toBe(CACHE);
  });

  it('does not cache errors and maps them to status codes', async () => {
    pkg.getVerdict.mockRejectedValueOnce(new pkg.NameNotFoundError('nope.eth'));
    const notFound = await check(checkReq('nope.eth'));
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get('cache-control')).toBe('no-store');
    expect(notFound.headers.get('x-demo-mock')).toBeNull();

    vi.spyOn(console, 'error').mockImplementation(() => {});
    pkg.getVerdict.mockRejectedValueOnce(new pkg.UpstreamError('rpc down'));
    const busy = await check(checkReq('mute.eth'));
    expect(busy.status).toBe(503);
    expect(busy.headers.get('cache-control')).toBe('no-store');
    expect(await busy.json()).toEqual({ error: 'Mainnet data source is busy, try again' });
  });

  it('rejects a malformed name with 400 before reading the chain', async () => {
    const res = await check(checkReq('bad name'));
    expect(res.status).toBe(400);
    expect(pkg.getVerdict).not.toHaveBeenCalled();
  });

  it('MAINNET_MOCK=1 serves the mock with x-demo-mock and no caching', async () => {
    vi.stubEnv('MAINNET_MOCK', '1');
    const res = await mute();
    expect(res.status).toBe(200);
    expect(res.headers.get('x-demo-mock')).toBe('1');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(pkg.getMutePanel).not.toHaveBeenCalled();
    expect((await postCheck()).headers.get('x-demo-mock')).toBe('1');
  });

  it('keeps the 405 convention on live routes', async () => {
    const res = await postCheck();
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET');
    expect(res.headers.get('x-demo-mock')).toBeNull();
  });
});
