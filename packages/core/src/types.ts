// The contract every Changed Hands package codes to (PRD section 5).
// Pure types only: no runtime code, no I/O.

export type Hex = `0x${string}`;

/** What a name looks like right now, as read from ENS. */
export interface NameSnapshot {
  /** Full name, e.g. alice-7k2q.demo.eth */
  name: string;
  /** Registry owner (null = unregistered/expired). */
  owner: Hex | null;
  resolvedAddress: Hex | null;
  /** ENSv2 EAC version (re-registration counter); v1 fallback: registration block. */
  version: bigint;
  /** Unix seconds (0 = unknown). */
  expiresAt: number;
  registrationTx?: Hex;
  source: 'v2' | 'v1';
  readAt: number;
}

/** What the agent recorded the first time it paid a name. */
export interface Pin {
  name: string;
  owner: Hex;
  resolvedAddress: Hex;
  version: bigint;
  pinnedAt: number;
}

/** decide() returns the first five; the Guard adds PIN_WRITE_FAILED when it cannot record a new pin. */
export type RefuseCode = 'VERSION_CHANGED' | 'UNREGISTERED' | 'EXPIRED' | 'NO_ADDRESS' | 'INVALID_NAME' | 'PIN_WRITE_FAILED';

export type Decision =
  /** First payment: pin then pay. */
  | { kind: 'pin'; reason: string }
  /** Same version, same owner (address rotation OK). */
  | { kind: 'pay'; reason: string }
  /** Same version, new owner (transfer): pay needs confirm, then re-pin. */
  | { kind: 'warn'; reason: string }
  | { kind: 'refuse'; reason: string; code: RefuseCode };

export interface NameReader {
  read(name: string): Promise<NameSnapshot>;
}

export interface PinStore {
  get(name: string): Promise<Pin | null>;
  put(pin: Pin): Promise<{ txHash?: Hex }>;
}

/** On-chain outcome of a payment attempt through the governed account. */
export interface PayOutcome {
  status: 'allowed' | 'rejected';
  txHash: Hex;
  account: Hex;
  /** The governed account's revert reason or status, verbatim (e.g. "TargetNotWhitelisted", "COMPLETED"). */
  reason?: string;
}

/** Governed account; returns the on-chain outcome either way. */
export interface Payer {
  pay(to: Hex, amount: string): Promise<PayOutcome>;
  /** Add the pinned owner's address to the allowlist. */
  allow(to: Hex): Promise<{ txHash?: Hex }>;
  /**
   * Whether `to` is on the allowlist. The allowlist is global (one per governed
   * account, e.g. PayeeGate.pinned[to]), not per name.
   */
  isAllowed(to: Hex): Promise<boolean>;
}

/** Collapsed outcome for UIs: maps 1:1 onto the demo API's `Verdict`. */
export type Verdict = 'paid' | 'refused' | 'warn';

export interface SafePayResult {
  /** paid = the governed account allowed the payment; warn = transfer needs confirmation; refused = anything else. */
  verdict: Verdict;
  decision: Decision;
  /** Human sentence, e.g. "alice.demo.eth changed hands: re-registered (version 1 → 2)". */
  reason: string;
  /** The effective pin after the call: what the pin store holds (null if nothing was ever pinned). */
  pin: Pin | null;
  /** The snapshot the decision was made on. */
  current: NameSnapshot;
  /** Present only when the governed account allowed the payment. */
  payment?: { txHash: Hex; amount: string; to: Hex };
  /**
   * The governed account's on-chain outcome. Absent when no on-chain call was made:
   * a transfer warning without confirmation, or a refusal whose attempt was skipped.
   */
  governance?: PayOutcome;
  /** Why a refusal was not submitted to the governed account, e.g. "attempt skipped: no resolved address". */
  attemptSkipped?: string;
  /** Present when the guard tried to write a pin during this call. */
  pinWrite?: { txHash?: Hex; failed?: boolean; error?: string };
  /** Present when the guard added an address to the allowlist during this call. */
  allow?: { to: Hex; txHash?: Hex };
  /** The re-registration tx of the current owner, when the name changed hands. */
  reRegistrationTx?: Hex;
  /** Present when the payment went through on a verified owner override. */
  override?: { signer: Hex };
}

export interface GuardDeps {
  reader: NameReader;
  store: PinStore;
  payer: Payer;
  /** Current time in unix seconds. Defaults to the system clock. */
  clock?: () => number;
  /** On refuse, still submit the attempt so the governed account rejects it on-chain. Default true. */
  attemptOnRefuse?: boolean;
  /** The only address whose EIP-191 signature can override a refusal. No signer = no overrides. */
  overrideSigner?: Hex;
  /** Chain id bound into the override message. Default 11155111 (Sepolia). */
  chainId?: number;
}

export interface SafePayOptions {
  /** Pay a name that was transferred (same version, new owner); re-pins to the new owner. */
  confirmTransfer?: boolean;
  /** Owner-signed override of a refusal or warning. */
  overrideBy?: { signature: Hex; signer: Hex };
}
