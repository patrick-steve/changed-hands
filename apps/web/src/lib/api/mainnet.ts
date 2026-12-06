import {
  getMutePanel,
  getVerdict,
  InvalidNameError,
  NameNotFoundError,
  UnsupportedNameError,
  UpstreamError,
  type MainnetVerdict as PkgVerdict,
  type MutePanel as PkgMutePanel,
} from '@changed-hands/mainnet';

import { getMockBackend } from './backend';
import { DemoError } from './errors';
import { handle } from './http';
import type { MainnetVerdict, MutePanel } from './types';

/**
 * Adapter between `@changed-hands/mainnet` (live ENS reads, unix SECONDS) and
 * the API contract (`MainnetVerdict` / `MutePanel`, epoch MILLISECONDS).
 * Mainnet reads need no wallet, so these run regardless of DEMO_MOCK.
 */

/** `MAINNET_MOCK=1` keeps /api/check and /api/mute on the mock backend. */
export function isMainnetMock(): boolean {
  return process.env.MAINNET_MOCK === '1';
}

/** Successful live responses are cached at the CDN so judge traffic is absorbed. */
export const LIVE_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=600';

const BUSY_MESSAGE = 'Mainnet data source is busy, try again';

/** Drops undefined fields and converts unix seconds to epoch milliseconds. */
function toVerdict(v: PkgVerdict): MainnetVerdict {
  const out: MainnetVerdict = { name: v.name, changedHands: v.changedHands };
  if (v.previousOwner !== undefined) out.previousOwner = v.previousOwner;
  if (v.newOwner !== undefined) out.newOwner = v.newOwner;
  if (v.reRegisteredTx !== undefined) out.reRegisteredTx = v.reRegisteredTx;
  if (v.reRegisteredAt !== undefined) out.reRegisteredAt = v.reRegisteredAt * 1000;
  if (v.premiumEth !== undefined) out.premiumEth = v.premiumEth;
  return out;
}

/**
 * Maps package errors to HTTP. Only the package's own sanitised messages are
 * passed on for 400/404; upstream failures and anything unexpected become a
 * friendly 503 so raw RPC details never reach the client.
 */
function toDemoError(err: unknown): DemoError {
  if (err instanceof InvalidNameError || err instanceof UnsupportedNameError) {
    return new DemoError(400, err.message);
  }
  if (err instanceof NameNotFoundError) return new DemoError(404, err.message);
  if (err instanceof UpstreamError) {
    console.error('[api] mainnet upstream error', err.message);
    return new DemoError(503, BUSY_MESSAGE);
  }
  console.error('[api] unexpected mainnet error', err);
  return new DemoError(503, BUSY_MESSAGE);
}

export async function checkMainnet(name: string): Promise<MainnetVerdict> {
  try {
    return toVerdict(await getVerdict(name));
  } catch (err) {
    throw toDemoError(err);
  }
}

export async function muteMainnet(): Promise<MutePanel> {
  try {
    const panel: PkgMutePanel = await getMutePanel();
    return {
      ...toVerdict(panel),
      inflows: panel.inflows.map((i) => ({ ...i, at: i.at * 1000 })),
    };
  } catch (err) {
    throw toDemoError(err);
  }
}

/**
 * Serves a mainnet route. Live by default (CDN-cached on success, no
 * `x-demo-mock`); with `MAINNET_MOCK=1` it uses the mock backend and keeps
 * the `x-demo-mock` header.
 */
export function serveMainnet<T>(
  live: () => Promise<T>,
  mock: (backend: ReturnType<typeof getMockBackend>) => Promise<T>,
) {
  if (isMainnetMock()) return handle(() => mock(getMockBackend()), { mock: true });
  return handle(live, { mock: false, cache: LIVE_CACHE_CONTROL });
}
