// Types mirror coordination/API.md field-for-field. Do not add fields here
// without changing the API contract first.

export type Hex = `0x${string}`;

export interface MainnetVerdict {
  name: string;
  changedHands: boolean;
  previousOwner?: Hex;
  newOwner?: Hex;
  reRegisteredTx?: Hex;
  /** unix seconds */
  reRegisteredAt?: number;
  /** decimal ETH string, "0" when no premium was paid */
  premiumEth?: string;
}

export interface MutePanel extends MainnetVerdict {
  inflows: { txHash: Hex; amountUsd: number; token: 'USDC'; at: number }[];
}

/** Base class so callers can `instanceof MainnetError` and map to HTTP status. */
export class MainnetError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'INVALID_NAME'
      | 'UNSUPPORTED_NAME'
      | 'NAME_NOT_FOUND'
      | 'UPSTREAM',
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Not a syntactically valid / normalisable ENS name. */
export class InvalidNameError extends MainnetError {
  constructor(name: string, detail?: string) {
    super(`"${name}" is not a valid ENS name${detail ? `: ${detail}` : ''}`, 'INVALID_NAME');
  }
}

/** Valid name, but not a .eth second-level name (subnames, other TLDs). */
export class UnsupportedNameError extends MainnetError {
  constructor(name: string) {
    super(`"${name}" is not supported: only .eth second-level names (label.eth) can be checked`, 'UNSUPPORTED_NAME');
  }
}

/** A .eth 2LD with no ENSv1 or ENSv2 history: it has never been registered. */
export class NameNotFoundError extends MainnetError {
  constructor(name: string) {
    super(`"${name}" has never been registered on ENSv2 (and has no ENSv1 history)`, 'NAME_NOT_FOUND');
  }
}

/** RPC or Blockscout failed after timeout and retry. */
export class UpstreamError extends MainnetError {
  constructor(message: string, readonly cause?: unknown) {
    super(message, 'UPSTREAM');
  }
}
