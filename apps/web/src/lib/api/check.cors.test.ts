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

import { GET, OPTIONS } from '@/app/api/check/route';

import { verdictSentence } from './lookup';

const req = (name: string) =>
  new Request(`http://localhost/api/check?name=${encodeURIComponent(name)}`, {
    headers: { origin: 'https://example.com' },
  });

describe('GET /api/check is open to any origin', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('adds CORS headers to a success and keeps the CDN cache', async () => {
    pkg.getVerdict.mockResolvedValue({ name: 'vitalik.eth', changedHands: false });
    const res = await GET(req('vitalik.eth'));
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('cache-control')).toContain('s-maxage=300');
    expect(await res.json()).toEqual({ name: 'vitalik.eth', changedHands: false });
  });

  it('adds CORS headers to errors too', async () => {
    const res = await GET(req('bad name'));
    expect(res.status).toBe(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('answers the preflight', () => {
    const res = OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS');
  });
});

describe('verdictSentence', () => {
  it('reads plainly for both outcomes', () => {
    expect(verdictSentence({ name: 'rate.eth', changedHands: true, reRegisteredAt: Date.UTC(2026, 11, 1) })).toBe(
      "rate.eth changed hands on 1 Dec 2026. It now belongs to someone new: don't pay it by name without checking.",
    );
    expect(verdictSentence({ name: 'vitalik.eth', changedHands: false })).toBe(
      'vitalik.eth has not changed hands: no re-registration by someone new on record.',
    );
  });
});
