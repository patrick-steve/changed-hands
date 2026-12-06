// In-memory fakes of the guard's I/O ports. Deterministic and network-free, for
// tests here and in other packages (e.g. the agent's prompt-injection tests).
import { normalizeName } from './decide';
import type { Hex, NameReader, NameSnapshot, PayOutcome, Payer, Pin, PinStore } from './types';

/** Deterministic 32-byte "tx hash" from a tag and a counter, e.g. 0x7061…0001. */
export function fakeTxHash(tag: string, n: number): Hex {
  const tagHex = Array.from(tag.slice(0, 8))
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('');
  return `0x${tagHex.padEnd(16, '0')}${n.toString(16).padStart(48, '0')}`;
}

/** Pin store backed by a Map. `failWith` simulates a revoked pin-writing role. */
export class InMemoryPinStore implements PinStore {
  private readonly pins = new Map<string, Pin>();
  /** Every successful put, in order. */
  readonly writes: Pin[] = [];
  /** When set, put() rejects with this error and stores nothing. */
  failWith: Error | null = null;

  constructor(initial: Pin[] = []) {
    for (const pin of initial) this.pins.set(normalizeName(pin.name), { ...pin });
  }

  async get(name: string): Promise<Pin | null> {
    const pin = this.pins.get(normalizeName(name));
    return pin ? { ...pin } : null;
  }

  async put(pin: Pin): Promise<{ txHash?: Hex }> {
    if (this.failWith) throw this.failWith;
    const stored = { ...pin, name: normalizeName(pin.name) };
    this.pins.set(stored.name, stored);
    this.writes.push({ ...stored });
    return { txHash: fakeTxHash('pin', this.writes.length) };
  }
}

/** Name reader whose state the test sets. Unknown names read as unregistered. */
export class FakeNameReader implements NameReader {
  private readonly names = new Map<string, NameSnapshot>();
  /** Every name read, normalised, in order. */
  readonly reads: string[] = [];
  /** When set, read() rejects with this error (e.g. a flaky RPC). */
  failWith: Error | null = null;

  constructor(initial: NameSnapshot[] = []) {
    for (const s of initial) this.set(s);
  }

  /** Replace the full snapshot for a name. */
  set(snapshot: NameSnapshot): void {
    this.names.set(normalizeName(snapshot.name), { ...snapshot, name: normalizeName(snapshot.name) });
  }

  /** Patch a name's snapshot, e.g. `update(name, { owner: bob, version: 2n })` for a re-registration. */
  update(name: string, patch: Partial<Omit<NameSnapshot, 'name'>>): void {
    const key = normalizeName(name);
    const prev = this.names.get(key);
    if (!prev) throw new Error(`FakeNameReader: ${key} has no snapshot to update; call set() first`);
    this.names.set(key, { ...prev, ...patch });
  }

  async read(name: string): Promise<NameSnapshot> {
    const key = normalizeName(name);
    this.reads.push(key);
    if (this.failWith) throw this.failWith;
    const snapshot = this.names.get(key);
    if (snapshot) return { ...snapshot };
    return { name: key, owner: null, resolvedAddress: null, version: 0n, expiresAt: 0, source: 'v2', readAt: 0 };
  }
}

export type FakePayerCall = { method: 'pay'; to: Hex; amount: string; outcome: PayOutcome } | { method: 'allow'; to: Hex };

/**
 * Governed account with one global allowlist (like PayeeGate.pinned[to]): pays allowlisted payees ("COMPLETED") and
 * rejects everyone else ("TargetNotWhitelisted"), recording every call.
 * `misbehave = 'always-allow'` simulates a broken account, to test the guard's invariant check.
 */
export class FakePayer implements Payer {
  readonly account: Hex;
  private readonly allowlist = new Set<string>();
  readonly calls: FakePayerCall[] = [];
  misbehave: 'always-allow' | null = null;
  /** When set, allow() rejects with this error. */
  allowFailsWith: Error | null = null;
  private txCount = 0;

  constructor(opts: { account?: Hex; allowlist?: Hex[] } = {}) {
    this.account = opts.account ?? '0xacc0000000000000000000000000000000000001';
    for (const a of opts.allowlist ?? []) this.allowlist.add(a.toLowerCase());
  }

  /** Synchronous allowlist check, for test assertions. */
  allowlisted(to: Hex): boolean {
    return this.allowlist.has(to.toLowerCase());
  }

  async isAllowed(to: Hex): Promise<boolean> {
    return this.allowlisted(to);
  }

  get payCalls(): Extract<FakePayerCall, { method: 'pay' }>[] {
    return this.calls.filter((c): c is Extract<FakePayerCall, { method: 'pay' }> => c.method === 'pay');
  }

  get allowCalls(): Extract<FakePayerCall, { method: 'allow' }>[] {
    return this.calls.filter((c): c is Extract<FakePayerCall, { method: 'allow' }> => c.method === 'allow');
  }

  async allow(to: Hex): Promise<{ txHash?: Hex }> {
    if (this.allowFailsWith) throw this.allowFailsWith;
    this.allowlist.add(to.toLowerCase());
    this.calls.push({ method: 'allow', to });
    return { txHash: fakeTxHash('allow', ++this.txCount) };
  }

  async pay(to: Hex, amount: string): Promise<PayOutcome> {
    const allowed = this.misbehave === 'always-allow' || this.allowlisted(to);
    const outcome: PayOutcome = allowed
      ? { status: 'allowed', txHash: fakeTxHash('pay', ++this.txCount), account: this.account, reason: 'COMPLETED' }
      : { status: 'rejected', txHash: fakeTxHash('reject', ++this.txCount), account: this.account, reason: 'TargetNotWhitelisted' };
    this.calls.push({ method: 'pay', to, amount, outcome });
    return outcome;
  }
}
