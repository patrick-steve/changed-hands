/**
 * Demo API contract (v1). Mirrors coordination/API.md exactly.
 *
 * The demo page talks to the product only through /api/* routes whose
 * request and response bodies are typed here. Mock and live backends both
 * return these shapes, so the UI never needs to know which one is running.
 *
 * Timestamps (`expiresAt`, `pinnedAt`, `reRegisteredAt`, `at`) are Unix
 * epoch milliseconds, so the UI can pass them straight to `new Date()`.
 */

export type Hex = `0x${string}`;

// ---------------------------------------------------------------------------
// Core domain
// ---------------------------------------------------------------------------

/** Live read of a demo name: owner, resolved address, ENSv2 version, pin. */
export interface NameState {
  name: string;
  owner: Hex;
  resolvedAddress: Hex;
  /**
   * ENSv2 EAC version. Starts at 0 on first registration and ticks only
   * on unregister / re-register (the first take goes 0 -> 1).
   */
  version: number;
  expiresAt: number;
  pin: Pin | null;
  /** Set by the real backend while a tx is in flight; the mock may omit it. */
  pendingTx?: { kind: 'pay' | 'take' | 'revoke'; txHash: Hex };
}

/** What the guard remembered the first time it paid a name. */
export interface Pin {
  name: string;
  owner: Hex;
  version: number;
  pinnedAt: number;
  /** Tx that wrote the pin as a text record under the user's ENS name. */
  recordTx?: Hex;
  /**
   * True on a pin the agent tried and failed to write because the owner
   * revoked its record permission. The guard then fails closed: it refuses
   * the new payee and does not keep this pin. `recordTx` is absent.
   */
  recordWriteFailed?: boolean;
}

export type Verdict = 'paid' | 'refused' | 'warn';

export interface PayResult {
  verdict: Verdict;
  /** Human sentence, e.g. "alice-7k2q.soter-demo.eth changed hands 2 minutes ago". */
  reason: string;
  pin: Pin;
  current: NameState;
  /** Present when paid. */
  payment?: { txHash: Hex; amount: string; to: Hex };
  /**
   * Bloxchain governed account attempt, on-chain when present. Absent when
   * the guard refused without any on-chain attempt.
   */
  governance?: {
    status: 'allowed' | 'rejected';
    txHash: Hex;
    account: Hex;
    /**
     * The governed account's own revert reason or status, verbatim,
     * e.g. "TargetNotWhitelisted" when rejected, "COMPLETED" when allowed.
     */
    reason?: string;
    /**
     * The owner's on-chain approval that whitelists the payee. Set on the
     * first pay to a name and on an override (new payee).
     */
    approvalTx?: Hex;
  };
  reRegistrationTx?: Hex;
}

export interface AgentResult {
  reply: string;
  /**
   * Live backend only: 'llm' when Claude chose the tool call, 'fallback'
   * when the rule-based parser drove the same pay tool (no API key, API
   * error or timeout). The guard decides either way. The mock omits it.
   */
  mode?: 'llm' | 'fallback';
  toolCalls: {
    tool: 'pay';
    input: { name: string; amount: string };
    result: PayResult;
  }[];
}

/** Did a mainnet name change hands? (GET /api/check) */
export interface MainnetVerdict {
  name: string;
  changedHands: boolean;
  previousOwner?: Hex;
  newOwner?: Hex;
  reRegisteredTx?: Hex;
  reRegisteredAt?: number;
  premiumEth?: string;
}

/** The live mainnet mute.eth story (GET /api/mute). */
export interface MutePanel extends MainnetVerdict {
  inflows: { txHash: Hex; amountUsd: number; token: 'USDC'; at: number }[];
}

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

/** POST /api/session */
export type SessionRequest = Record<string, never>;

/** POST /api/pay */
export interface PayRequest {
  name: string;
  /** Decimal USDC amount, e.g. "5". */
  amount: string;
}

/** POST /api/take */
export interface TakeRequest {
  name: string;
}

/** POST /api/agent */
export interface AgentRequest {
  name: string;
  message: string;
}

/**
 * POST /api/override
 * `'demo-owner'` asks the server to sign as the agent's human owner
 * (walletless demo). A real owner signature is a Hex string.
 */
export interface OverrideRequest {
  name: string;
  signature: Hex | 'demo-owner';
}

/** POST /api/revoke */
export interface RevokeRequest {
  name: string;
}

// ---------------------------------------------------------------------------
// Response bodies
// ---------------------------------------------------------------------------

/** POST /api/session */
export interface SessionResult {
  name: string;
  ownerA: Hex;
  pin: null;
  state: NameState;
}

/** POST /api/take */
export interface TakeResult {
  txHash: Hex;
  /** A fresh burner wallet per take. */
  newOwner: Hex;
  versionBefore: number;
  versionAfter: number;
}

/** POST /api/revoke */
export interface RevokeResult {
  txHash: Hex;
}

/** GET /api/stats */
export interface StatsResult {
  reRegisteredToday: number;
  reRegisteredSinceV2: number;
  premiumsUsd: number;
}

/** Every route: `{ error }` with a 4xx/5xx status. */
export interface ApiError {
  error: string;
}
