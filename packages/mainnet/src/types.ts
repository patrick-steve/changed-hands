// Types mirror coordination/API.md field-for-field. Do not add fields here
// without changing the API contract first.

export type Hex = `0x${string}`;

export interface MainnetVerdict {
  name: string;
  changedHands: boolean;
  /**
   * Who held the name before. For an earlier ENSv2 registration this is the
   * owner at that purchase, not necessarily the holder when it expired. For
   * ENSv1 it is the registry controller. Omitted when it cannot be recovered.
   */
  previousOwner?: Hex;
  newOwner?: Hex;
  reRegisteredTx?: Hex;
  /** Unix SECONDS (not ms; the web route converts). */
  reRegisteredAt?: number;
  /**
   * APPROXIMATE ETH at today's price: the premium is paid in USDC and converted
   * with the live ETH/USD price. "0" when no premium was paid; omitted when
   * the token or the price is unknown.
   */
  premiumEth?: string;
}

export interface MutePanel extends MainnetVerdict {
  /** `at` is unix SECONDS; amountUsd counts USDC as 1 USD. */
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
