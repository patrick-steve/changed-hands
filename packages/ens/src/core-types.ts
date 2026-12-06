// The PRD section 5 interfaces this package implements, copied verbatim.
// TODO(core): once `feat/core-guard` is merged, delete this file and import
// these types from `@changed-hands/core` instead. They must stay structurally
// identical to packages/core/src/types.ts until then.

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

export interface NameReader {
  read(name: string): Promise<NameSnapshot>;
}

export interface PinStore {
  get(name: string): Promise<Pin | null>;
  put(pin: Pin): Promise<{ txHash?: Hex }>;
}
