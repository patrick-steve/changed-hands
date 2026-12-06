// Client for the demo API (coordination/API.md). The demo page talks to the product only through here.
//
// Resilience rules (agreed with -a9):
// - GETs time out after 12 s; POSTs after 115 s, because the live backend waits for
//   Sepolia blocks (~12 s each, up to three in a row; routes have maxDuration 120);
// - GETs retry twice with backoff (public RPCs flake);
// - POSTs never auto-retry (a pay or take must not run twice); the UI offers a manual retry;
// - while the server serves mock data it sends `x-demo-mock: 1`, and the page shows a badge.

import type {
  AgentResult,
  MainnetVerdict,
  MutePanel,
  NameState,
  PayResult,
  RevokeResult,
  SessionResult,
  StatsResult,
  TakeResult,
} from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number | null,
    public retryable: boolean,
  ) {
    super(message);
  }
}

const GET_TIMEOUT_MS = 12_000;
const POST_TIMEOUT_MS = 115_000;
const GET_RETRIES = 2;

/** "server": the API said it serves mock data (x-demo-mock: 1). */
export type MockMode = "off" | "server";
let mockMode: MockMode = "off";
const mockListeners = new Set<(m: MockMode) => void>();
export function onMockChange(fn: (m: MockMode) => void) {
  mockListeners.add(fn);
  fn(mockMode);
  return () => {
    mockListeners.delete(fn);
  };
}
function setMode(m: MockMode) {
  if (mockMode === m) return;
  mockMode = m;
  mockListeners.forEach((fn) => fn(m));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function once<T>(path: string, init: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.method === "POST" ? POST_TIMEOUT_MS : GET_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      signal: ctrl.signal,
      headers: { "content-type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
    });
  } catch (e) {
    const timedOut = (e as Error).name === "AbortError";
    throw new ApiError(
      timedOut ? "The network took too long to answer." : "Couldn't reach the server.",
      null,
      true,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let message = `Request failed (${res.status}).`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, res.status, res.status >= 500 || res.status === 429);
  }
  if (res.headers.get("x-demo-mock") === "1") setMode("server");
  return (await res.json()) as T;
}

async function request<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const init: RequestInit = { method, body: body === undefined ? undefined : JSON.stringify(body) };
  const attempts = method === "GET" ? GET_RETRIES + 1 : 1;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await once<T>(path, init);
    } catch (e) {
      lastErr = e;
      if (!(e instanceof ApiError) || !e.retryable || i === attempts - 1) break;
      await sleep(600 * 2 ** i);
    }
  }
  throw lastErr;
}

const q = (name: string) => encodeURIComponent(name);

export const api = {
  session: () => request<SessionResult>("POST", "/api/session", {}),
  state: (name: string) => request<NameState>("GET", `/api/state?name=${q(name)}`),
  pay: (name: string, amount: string) => request<PayResult>("POST", "/api/pay", { name, amount }),
  take: (name: string) => request<TakeResult>("POST", "/api/take", { name }),
  agent: (name: string, message: string) =>
    request<AgentResult>("POST", "/api/agent", { name, message }),
  override: (name: string) =>
    request<PayResult>("POST", "/api/override", { name, signature: "demo-owner" }),
  revoke: (name: string) => request<RevokeResult>("POST", "/api/revoke", { name }),
  check: (name: string) => request<MainnetVerdict>("GET", `/api/check?name=${q(name)}`),
  mute: () => request<MutePanel>("GET", "/api/mute"),
  stats: () => request<StatsResult>("GET", "/api/stats"),
};

/** 404 "Unknown demo name": the server no longer knows this session. Retrying can't help; start over. */
export function isExpired(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404 && /unknown demo name/i.test(e.message);
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong.";
}
