// Demo API types, copied from coordination/API.md (v1 + a9's answers).
// When apps/web/src/lib/api/types.ts lands on main, re-export from there instead.

export type Hex = `0x${string}`;

export interface Pin {
  name: string;
  owner: Hex;
  version: number;
  pinnedAt: number;
  recordTx?: Hex;
  /** The pin couldn't be written on-chain because the owner revoked the agent's role. */
  recordWriteFailed?: boolean;
}

export interface NameState {
  name: string;
  owner: Hex;
  resolvedAddress: Hex;
  version: number;
  expiresAt: number;
  pin: Pin | null;
  /** Set by the real backend while a tx is submitted but unconfirmed. The mock never sets it. */
  pendingTx?: { kind: "pay" | "take" | "revoke"; txHash: Hex };
}

export type Verdict = "paid" | "refused" | "warn";

export interface Governance {
  status: "allowed" | "rejected";
  txHash: Hex;
  account: Hex;
  /** Contract revert reason, verbatim (requested by -77; optional until a9 adds it). */
  reason?: string;
  /** The owner's one-time on-chain approval of a new payee (PayeeGate.setPinned), on the first pay only. */
  approvalTx?: Hex;
}

export interface PayResult {
  verdict: Verdict;
  reason: string;
  pin: Pin;
  current: NameState;
  payment?: { txHash: Hex; amount: string; to: Hex };
  /** Absent when the guard refused before any on-chain attempt (e.g. invalid name, pin not recordable). */
  governance?: Governance;
  reRegistrationTx?: Hex;
}

export interface AgentResult {
  reply: string;
  toolCalls: {
    tool: "pay";
    input: { name: string; amount: string };
    result: PayResult;
  }[];
}

export interface SessionResult {
  name: string;
  ownerA: Hex;
  pin: null;
  state: NameState;
}

export interface TakeResult {
  txHash: Hex;
  newOwner: Hex;
  versionBefore: number;
  versionAfter: number;
}

export interface RevokeResult {
  txHash: Hex;
}

export interface MainnetVerdict {
  name: string;
  changedHands: boolean;
  previousOwner?: Hex;
  newOwner?: Hex;
  reRegisteredTx?: Hex;
  reRegisteredAt?: number;
  premiumEth?: string;
}

export interface MutePanel extends MainnetVerdict {
  inflows: { txHash: Hex; amountUsd: number; token: "USDC"; at: number }[];
}

export interface Stats {
  reRegisteredToday: number;
  reRegisteredSinceV2: number;
  premiumsUsd: number;
}
