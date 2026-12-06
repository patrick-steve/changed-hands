import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import { DemoError } from './errors';
import { checkMainnet, muteMainnet } from './mainnet';

const A = `0x${'a'.repeat(40)}` as const;
const B = `0x${'b'.repeat(40)}` as const;
const TX = `0x${'c'.repeat(64)}` as const;

async function statusOf(p: Promise<unknown>): Promise<DemoError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(DemoError);
  return err as DemoError;
}

describe('mainnet adapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('converts seconds to milliseconds and omits undefined fields', async () => {
    pkg.getVerdict.mockResolvedValue({
      name: 'mute.eth',
      changedHands: true,
      previousOwner: A,
      newOwner: B,
      reRegisteredTx: TX,
      reRegisteredAt: 1_700_000_000,
      premiumEth: undefined,
    });
    const v = await checkMainnet('mute.eth');
    expect(v.reRegisteredAt).toBe(1_700_000_000_000);
    expect('premiumEth' in v).toBe(false);
    expect(v).toEqual({
      name: 'mute.eth',
      changedHands: true,
      previousOwner: A,
      newOwner: B,
      reRegisteredTx: TX,
      reRegisteredAt: 1_700_000_000_000,
    });
  });

  it('returns a bare verdict when the name never changed hands', async () => {
    pkg.getVerdict.mockResolvedValue({ name: 'nick.eth', changedHands: false, newOwner: A });
    expect(await checkMainnet('nick.eth')).toEqual({
      name: 'nick.eth',
      changedHands: false,
      newOwner: A,
    });
  });

  it('converts inflow timestamps on the mute panel', async () => {
    pkg.getMutePanel.mockResolvedValue({
      name: 'mute.eth',
      changedHands: true,
      reRegisteredAt: 100,
      inflows: [{ txHash: TX, amountUsd: 12.5, token: 'USDC', at: 200 }],
    });
    const panel = await muteMainnet();
    expect(panel.reRegisteredAt).toBe(100_000);
    expect(panel.inflows).toEqual([{ txHash: TX, amountUsd: 12.5, token: 'USDC', at: 200_000 }]);
  });

  it('maps package errors to HTTP statuses', async () => {
    pkg.getVerdict.mockRejectedValueOnce(new pkg.InvalidNameError('bad name'));
    expect((await statusOf(checkMainnet('x'))).status).toBe(400);
    pkg.getVerdict.mockRejectedValueOnce(new pkg.UnsupportedNameError('a.b.eth'));
    expect((await statusOf(checkMainnet('x'))).status).toBe(400);
    pkg.getVerdict.mockRejectedValueOnce(new pkg.NameNotFoundError('nope.eth'));
    expect((await statusOf(checkMainnet('x'))).status).toBe(404);
    pkg.getMutePanel.mockRejectedValueOnce(new pkg.UpstreamError('rpc down'));
    expect((await statusOf(muteMainnet())).status).toBe(503);
  });

  it('never leaks raw upstream or unexpected error messages', async () => {
    pkg.getVerdict.mockRejectedValueOnce(
      new pkg.UpstreamError('https://rpc.example/key=SECRET timed out'),
    );
    const upstream = await statusOf(checkMainnet('mute.eth'));
    expect(upstream.status).toBe(503);
    expect(upstream.message).toBe('Mainnet data source is busy, try again');

    pkg.getVerdict.mockRejectedValueOnce(new Error('boom SECRET'));
    const unexpected = await statusOf(checkMainnet('mute.eth'));
    expect(unexpected.status).toBe(503);
    expect(unexpected.message).not.toContain('SECRET');
  });
});
