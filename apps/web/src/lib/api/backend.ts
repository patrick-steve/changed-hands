import { getLiveBackend } from './live';
import { createMockBackend } from './mock';
import type {
  AgentRequest,
  AgentResult,
  MainnetVerdict,
  MutePanel,
  NameState,
  OverrideRequest,
  PayRequest,
  PayResult,
  RevokeRequest,
  RevokeResult,
  SessionResult,
  StatsResult,
  TakeRequest,
  TakeResult,
} from './types';

/**
 * Everything the /api routes need from the product. Routes only validate
 * input and call one method; a live (Sepolia + mainnet) implementation can
 * replace the mock without touching any route.
 *
 * Methods receive already-validated input. Throw `DemoError` to pick the
 * HTTP status (404 unknown name, 409 wrong state, 502 upstream RPC, ...).
 */
export interface DemoBackend {
  readonly kind: 'mock' | 'live';
  createSession(): Promise<SessionResult>;
  getState(name: string): Promise<NameState>;
  pay(req: PayRequest): Promise<PayResult>;
  take(req: TakeRequest): Promise<TakeResult>;
  agent(req: AgentRequest): Promise<AgentResult>;
  override(req: OverrideRequest): Promise<PayResult>;
  revoke(req: RevokeRequest): Promise<RevokeResult>;
  /** Any mainnet name, e.g. "mute.eth". */
  check(name: string): Promise<MainnetVerdict>;
  mute(): Promise<MutePanel>;
  stats(): Promise<StatsResult>;
}

/** True unless DEMO_MOCK is explicitly "0". */
export function isMockEnabled(): boolean {
  return process.env.DEMO_MOCK !== '0';
}

let mockBackend: DemoBackend | undefined;

/** The in-memory mock, regardless of DEMO_MOCK (used by MAINNET_MOCK=1). */
export function getMockBackend(): DemoBackend {
  mockBackend ??= createMockBackend();
  return mockBackend;
}

/**
 * The backend every route dispatches to: the mock unless DEMO_MOCK=0, then
 * the live Sepolia backend (503 "Live demo not configured" until its env
 * and deployments are in place).
 */
export function getBackend(): DemoBackend {
  return isMockEnabled() ? getMockBackend() : getLiveBackend();
}
