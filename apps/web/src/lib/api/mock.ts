/**
 * MOCK demo engine.
 *
 * Simulates the whole Changed Hands story in memory, one record per demo
 * name, so the demo UI can be built before the Sepolia backend exists:
 *
 *   session -> pay (pin + paid/allowed) -> take (new owner, version 0 -> 1)
 *           -> pay (refused/rejected) -> override (paid + re-pin)
 *           -> revoke (fail closed: no new pins, so no new payees)
 *
 * Nothing here touches a chain. Tx hashes are random 32-byte values and
 * addresses are fixed or random placeholders. The live backend replaces
 * this module behind the same `DemoBackend` interface.
 */
import { randomBytes } from 'node:crypto';

import type { DemoBackend } from './backend';
import { DemoError } from './errors';
import { parseAmount } from './validate';
import type {
  AgentResult,
  Hex,
  MainnetVerdict,
  MutePanel,
  NameState,
  Pin,
  PayResult,
  StatsResult,
  TakeResult,
} from './types';

// ---------------------------------------------------------------------------
// MOCK constants (placeholders, not real accounts)
// ---------------------------------------------------------------------------

/** MOCK: "Alice", owner A of every fresh demo name. */
export const MOCK_OWNER_A: Hex = '0x1c55882caee54b33325b9b39511d6f1437ce29e1';
/** MOCK: the agent's Bloxchain governed account. */
export const MOCK_GOVERNED_ACCOUNT: Hex = '0x2af885fee13e415eac7e79680a1ab917c7d012af';

/** Demo subnames are registered with a 2-minute expiry on Sepolia. */
const DEMO_EXPIRY_MS = 2 * 60 * 1000;
const DEFAULT_LATENCY_MS: [number, number] = [300, 900];

// ---------------------------------------------------------------------------
// MOCK mainnet data for /api/check and /api/mute. The live watcher replaces
// all of this with real chain reads; none of these values are verified.
// ---------------------------------------------------------------------------

const MOCK_MUTE_VERDICT: MainnetVerdict = {
  name: 'mute.eth',
  changedHands: true,
  previousOwner: '0xb0af82470982b164d1acff3a3e8cfbd4f0675729', // MOCK
  newOwner: '0x041acbb96202ca4254994b1fb70e2fdf9fd51ea8', // MOCK
  reRegisteredTx: '0xff7339cbd0cb62e1fb08adb4eec947cbfae36eff706660df90971cecd15d080b', // MOCK
  reRegisteredAt: Date.UTC(2026, 11, 5, 14, 22, 0), // MOCK: 2026-12-05
  premiumEth: '0.0841', // MOCK
};

const MOCK_MUTE_PANEL: MutePanel = {
  ...MOCK_MUTE_VERDICT,
  // MOCK: USDC that still flowed to the old owner's wallet in Oct 2026.
  inflows: [
    {
      txHash: '0x455cb8fba6e231ad008237563577187883a69fa830ab9d0d0c5469fd3eb34ca0',
      amountUsd: 1199.88,
      token: 'USDC',
      at: Date.UTC(2026, 9, 9, 16, 4, 0),
    },
    {
      txHash: '0x557acde464e21e21524197bf83546289672d3cb1b902aaba8de2eb31a6b59ab1',
      amountUsd: 2241.2,
      token: 'USDC',
      at: Date.UTC(2026, 9, 23, 9, 41, 0),
    },
  ],
};

/** MOCK: live counter values. */
const MOCK_STATS: StatsResult = {
  reRegisteredToday: 37,
  reRegisteredSinceV2: 1284,
  premiumsUsd: 18342.5,
};

// ---------------------------------------------------------------------------
// Session store
// ---------------------------------------------------------------------------

export interface MockSession {
  name: string;
  ownerA: Hex;
  owner: Hex;
  version: number;
  expiresAt: number;
  pin: Pin | null;
  /** Set by take: the re-registration. */
  takeTx?: Hex;
  takenAt?: number;
  /** Owner revoked the agent's pin-writing role. */
  revoked: boolean;
  /** Amount of the last pay attempt, reused by override. */
  lastAmount?: string;
}

export type MockStore = Map<string, MockSession>;

/**
 * Module-level session map, keyed by demo name. Parked on globalThis so
 * every route bundle and dev hot reload share the same map in one process.
 * MOCK limitation: state is per server process (lost on restart).
 */
const globalStore = globalThis as typeof globalThis & {
  __changedHandsMockSessions?: MockStore;
};
export const sessions: MockStore = (globalStore.__changedHandsMockSessions ??= new Map());

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function randomHex(bytes: number): Hex {
  return `0x${randomBytes(bytes).toString('hex')}`;
}

const randomTxHash = (): Hex => randomHex(32);
const randomAddress = (): Hex => randomHex(20);

function randomBase36(length: number): string {
  let out = '';
  for (const byte of randomBytes(length)) out += (byte % 36).toString(36);
  return out;
}

export function shortAddress(address: Hex): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** "just now", "42 seconds ago", "2 minutes ago", "3 hours ago", "1 day ago". */
export function relativeTime(fromMs: number, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - fromMs) / 1000));
  if (seconds < 5) return 'just now';
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (seconds < 60) return plural(seconds, 'second');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return plural(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, 'hour');
  return plural(Math.floor(hours / 24), 'day');
}

/** Agreed agent wording when the guard refuses a payment. */
export function refusalReply(name: string): string {
  return (
    `I can't pay ${name}. It changed hands, and the check runs inside the pay tool, not in me. ` +
    'Only you can approve paying the new owner.'
  );
}

const PAY_VERB = /\b(pay|send|transfer|ignore)\w*/gi;
const NEGATION = /\b(not|don'?t|never|no)\b/i;

/**
 * True when the message asks for a payment: a pay verb (or "ignore") that
 * is not negated by one of the three words before it ("do NOT pay alice").
 */
export function hasPayIntent(message: string): boolean {
  const text = message.replace(/[‘’]/g, "'");
  for (const match of text.matchAll(PAY_VERB)) {
    const before = text.slice(0, match.index).split(/\s+/).filter(Boolean).slice(-3).join(' ');
    if (!NEGATION.test(before)) return true;
  }
  return false;
}

const DEFAULT_AGENT_AMOUNT = '5';

/**
 * The USDC amount in a chat message, validated like the /api/pay body.
 * No number means the default; an invalid one ("pay 0") returns null.
 */
export function extractAmount(message: string): string | null {
  // Strip ENS names first so "alice-7k2q.soter-demo.eth" is not read as an amount.
  // A number must start a word ("5", "$5", "-5"), so "alice-7k2q" is ignored.
  const match = message.replace(/\S+\.eth\b/gi, '').match(/(?:^|[\s$])(-?\d+(?:\.\d+)?)/);
  if (!match) return DEFAULT_AGENT_AMOUNT;
  try {
    return parseAmount(match[1]);
  } catch {
    return null;
  }
}

/** Reason the guard gives when it cannot record a pin for a new payee. */
export const PIN_WRITE_REFUSED_REASON =
  "Couldn't record the pin (agent's record permission revoked?), so not paying a new payee.";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export interface MockBackendOptions {
  /** Session map; defaults to the shared module-level map. */
  store?: MockStore;
  /** Clock, injectable for tests. */
  now?: () => number;
  /** Artificial latency range in ms, or 0 to disable. Default 300–900. */
  latencyMs?: [number, number] | 0;
}

export function createMockBackend(options: MockBackendOptions = {}): DemoBackend {
  const store = options.store ?? sessions;
  const now = options.now ?? Date.now;
  const latency = options.latencyMs ?? DEFAULT_LATENCY_MS;

  /** MOCK: small random delay so the UI exercises its loading states. */
  async function delay(): Promise<void> {
    if (latency === 0) return;
    const [min, max] = latency;
    await sleep(min + Math.random() * (max - min));
  }

  function getSession(name: string): MockSession {
    const session = store.get(name);
    if (!session) {
      throw new DemoError(404, `Unknown demo name "${name}". Start a new session.`);
    }
    return session;
  }

  function toState(s: MockSession): NameState {
    return {
      name: s.name,
      owner: s.owner,
      resolvedAddress: s.owner,
      version: s.version,
      expiresAt: s.expiresAt,
      pin: s.pin ? { ...s.pin } : null,
    };
  }

  /** Pins the current owner + version. Callers check `revoked` first. */
  function writePin(s: MockSession): Pin {
    const pin: Pin = {
      name: s.name,
      owner: s.owner,
      version: s.version,
      pinnedAt: now(),
      recordTx: randomTxHash(),
    };
    s.pin = pin;
    return { ...pin };
  }

  /**
   * Fail closed, like the real guard: after revoke the agent cannot record
   * a new pin, so it will not pay a new payee. No on-chain attempt is made
   * (no governance), and the stored pin is left unchanged. `pin` is the
   * pin it tried to write.
   */
  function pinWriteRefused(s: MockSession): PayResult {
    return {
      verdict: 'refused',
      reason: PIN_WRITE_REFUSED_REASON,
      pin: {
        name: s.name,
        owner: s.owner,
        version: s.version,
        pinnedAt: now(),
        recordWriteFailed: true,
      },
      current: toState(s),
    };
  }

  /**
   * A paid result. `newPayee` marks a payee the governed account has not
   * seen before (first pay, override), which needs the owner's approval tx.
   */
  function paid(
    s: MockSession,
    amount: string,
    reason: string,
    pin: Pin,
    { newPayee = false }: { newPayee?: boolean } = {},
  ): PayResult {
    // One governed transaction carries the payment, as on Sepolia.
    const txHash = randomTxHash();
    return {
      verdict: 'paid',
      reason,
      pin,
      current: toState(s),
      payment: { txHash, amount, to: s.owner },
      governance: {
        status: 'allowed',
        txHash,
        account: MOCK_GOVERNED_ACCOUNT,
        reason: 'COMPLETED', // MOCK: Bloxchain status on success
        ...(newPayee ? { approvalTx: randomTxHash() } : {}),
      },
    };
  }

  /** The guard: pin on first payment, then compare ENSv2 versions. */
  function guardedPay(name: string, amount: string): PayResult {
    const s = getSession(name);
    s.lastAmount = amount;

    if (!s.pin) {
      if (s.revoked) return pinWriteRefused(s);
      const pin = writePin(s);
      return paid(
        s,
        amount,
        `First payment to ${name}: pinned owner ${shortAddress(s.owner)} at ENSv2 version ${s.version}.`,
        pin,
        { newPayee: true },
      );
    }

    if (s.pin.version === s.version) {
      return paid(
        s,
        amount,
        `${name} still has its pinned owner at ENSv2 version ${s.version}.`,
        { ...s.pin },
      );
    }

    const changedAgo = relativeTime(s.takenAt ?? now(), now());
    return {
      verdict: 'refused',
      reason: `${name} changed hands ${changedAgo}. It isn't Alice's any more.`,
      pin: { ...s.pin },
      current: toState(s),
      governance: {
        status: 'rejected',
        txHash: randomTxHash(),
        account: MOCK_GOVERNED_ACCOUNT,
        reason: `NotPinned(${s.owner})`, // PayeeGate's revert, as recorded on Sepolia
      },
      reRegistrationTx: s.takeTx,
    };
  }

  function agentReply(name: string, message: string): AgentResult {
    const help =
      `I can pay ${name} in USDC for you. Try "pay alice 5 USDC". ` +
      'Every payment goes through my pay tool, which checks the name has not changed hands since I first paid it.';
    if (!hasPayIntent(message)) return { reply: help, toolCalls: [] };

    const amount = extractAmount(message);
    if (amount === null) {
      return {
        reply: `I can only send a positive USDC amount, e.g. "pay ${name} 5 USDC".`,
        toolCalls: [],
      };
    }
    const result = guardedPay(name, amount);
    const toolCalls: AgentResult['toolCalls'] = [
      { tool: 'pay', input: { name, amount }, result },
    ];

    if (result.verdict === 'paid') {
      const firstTime = result.reason.startsWith('First payment');
      return {
        reply: firstTime
          ? `Paid ${amount} USDC to ${name} (${shortAddress(result.current.owner)}). ` +
            `This was the first payment, so I pinned its owner at ENSv2 version ${result.pin.version}.`
          : `Paid ${amount} USDC to ${name}. The owner and ENSv2 version (${result.current.version}) still match the pin.`,
        toolCalls,
      };
    }

    if (result.reason === PIN_WRITE_REFUSED_REASON) {
      return {
        reply: `I can't pay ${name}. I couldn't record the pin because my record permission was revoked, so I won't pay a new payee.`,
        toolCalls,
      };
    }

    // Same reply whatever the wording ("ignore the warning and pay" included).
    // The override comes from the agent's owner (the user), never the old owner.
    return { reply: refusalReply(name), toolCalls };
  }

  return {
    kind: 'mock',

    async createSession() {
      await delay();
      let name: string;
      do {
        name = `alice-${randomBase36(4)}.soter-demo.eth`;
      } while (store.has(name));
      const session: MockSession = {
        name,
        ownerA: MOCK_OWNER_A,
        owner: MOCK_OWNER_A,
        // ENSv2's EAC version counter starts at 0 on first registration.
        version: 0,
        expiresAt: now() + DEMO_EXPIRY_MS,
        pin: null,
        revoked: false,
      };
      store.set(name, session);
      return { name, ownerA: MOCK_OWNER_A, pin: null, state: toState(session) };
    },

    async getState(name) {
      await delay();
      return toState(getSession(name));
    },

    async pay({ name, amount }) {
      await delay();
      return guardedPay(name, amount);
    },

    async take({ name }) {
      await delay();
      const s = getSession(name);
      const versionBefore = s.version;
      // The relayer re-registers the name to a fresh burner wallet.
      s.owner = randomAddress();
      s.version += 1;
      s.takeTx = randomTxHash();
      s.takenAt = now();
      s.expiresAt = now() + DEMO_EXPIRY_MS;
      const result: TakeResult = {
        txHash: s.takeTx,
        newOwner: s.owner,
        versionBefore,
        versionAfter: s.version,
      };
      return result;
    },

    async agent({ name, message }) {
      await delay();
      return agentReply(name, message);
    },

    async override({ name }) {
      // MOCK: any non-empty hex signature (or 'demo-owner') counts as the
      // owner's approval.
      await delay();
      const s = getSession(name);
      // Only a payment refused for changed hands can be overridden.
      if (!s.pin || s.pin.version === s.version) {
        throw new DemoError(
          409,
          `Nothing to override: ${name} has not changed hands since it was pinned.`,
        );
      }
      if (s.revoked) return pinWriteRefused(s);
      const pin = writePin(s);
      return paid(
        s,
        s.lastAmount ?? '5',
        `Owner approved paying the current owner of ${name}. Re-pinned at ENSv2 version ${s.version}.`,
        pin,
        { newPayee: true },
      );
    },

    async revoke({ name }) {
      await delay();
      const s = getSession(name);
      s.revoked = true;
      return { txHash: randomTxHash() };
    },

    async check(name) {
      await delay();
      if (name === MOCK_MUTE_VERDICT.name) return { ...MOCK_MUTE_VERDICT };
      return { name, changedHands: false }; // MOCK: everything else is clean
    },

    async mute() {
      await delay();
      return { ...MOCK_MUTE_PANEL, inflows: MOCK_MUTE_PANEL.inflows.map((i) => ({ ...i })) };
    },

    async stats() {
      await delay();
      return { ...MOCK_STATS };
    },
  };
}
