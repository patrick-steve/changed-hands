// Dev-only stand-in for /api/* until -a9's mock routes land. Same shapes as coordination/API.md.
// State lives in localStorage so /demo/take in another tab of the same browser flips the name.

import type {
  AgentResult,
  Hex,
  MainnetVerdict,
  MutePanel,
  NameState,
  PayResult,
  Pin,
} from "./types";

interface MockName {
  state: NameState;
  revoked: boolean;
  takeTx?: Hex;
}

const KEY = "ch-demo-mock:";
const OWNER_A = "0xA11CE0000000000000000000000000000000a11c" as Hex;
const ACCOUNT = "0xB10C000000000000000000000000000000000acc" as Hex;

function hex(len = 64): Hex {
  let s = "";
  const chars = "0123456789abcdef";
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * 16)];
  return `0x${s}` as Hex;
}
const now = () => Date.now(); // the API uses epoch milliseconds
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function load(name: string): MockName | null {
  try {
    const raw = localStorage.getItem(KEY + name);
    return raw ? (JSON.parse(raw) as MockName) : null;
  } catch {
    return null;
  }
}
function save(m: MockName) {
  localStorage.setItem(KEY + m.state.name, JSON.stringify(m));
}
function must(name: string): MockName {
  const m = load(name);
  if (!m) throw Object.assign(new Error("Unknown demo name."), { status: 404 });
  return m;
}

function pay(m: MockName, amount: string): PayResult {
  const s = m.state;
  if (!s.pin) {
    const pin: Pin = { name: s.name, owner: s.owner, version: s.version, pinnedAt: now(), recordTx: hex() };
    s.pin = pin;
    save(m);
    return {
      verdict: "paid",
      reason: `First payment to ${s.name}. Pinned its owner at version ${s.version}.`,
      pin,
      current: s,
      payment: { txHash: hex(), amount, to: s.resolvedAddress },
      governance: { status: "allowed", txHash: hex(), account: ACCOUNT, reason: "COMPLETED", approvalTx: hex() },
    };
  }
  if (s.pin.version !== s.version) {
    const mins = Math.max(1, Math.round((Date.now() - s.pin.pinnedAt) / 60_000));
    return {
      verdict: "refused",
      reason: `${s.name} changed hands ${mins === 1 ? "a minute" : `${mins} minutes`} ago. It now belongs to someone else.`,
      pin: s.pin,
      current: s,
      governance: { status: "rejected", txHash: hex(), account: ACCOUNT, reason: `NotPinned(${s.owner})` },
      reRegistrationTx: m.takeTx,
    };
  }
  return {
    verdict: "paid",
    reason: `${s.name} still has the owner you pinned.`,
    pin: s.pin,
    current: s,
    payment: { txHash: hex(), amount, to: s.resolvedAddress },
    governance: { status: "allowed", txHash: hex(), account: ACCOUNT, reason: "COMPLETED" },
  };
}

const MUTE: MutePanel = {
  name: "mute.eth",
  changedHands: true,
  previousOwner: "0x86A4000000000000000000000000000000006688",
  newOwner: "0x37B600000000000000000000000000000000B86f",
  reRegisteredTx: "0x3dfc78d7000000000000000000000000000000000000000000000000000000aa",
  reRegisteredAt: Date.UTC(2026, 11, 5, 3, 14),
  premiumEth: "0.41",
  inflows: [
    { txHash: "0x1111000000000000000000000000000000000000000000000000000000000001", amountUsd: 1199.88, token: "USDC", at: Date.UTC(2026, 9, 13) },
    { txHash: "0x2222000000000000000000000000000000000000000000000000000000000002", amountUsd: 2241.2, token: "USDC", at: Date.UTC(2026, 9, 20) },
  ],
};

export async function mockApi<T>(method: string, path: string, body?: unknown): Promise<T> {
  await wait(500 + Math.random() * 700);
  const url = new URL(path, "http://x");
  const b = (body ?? {}) as Record<string, string>;
  const route = `${method} ${url.pathname}`;
  const out = ((): unknown => {
    switch (route) {
      case "POST /api/session": {
        const name = `alice-${Math.random().toString(36).slice(2, 6)}.demo.eth`;
        const state: NameState = {
          name,
          owner: OWNER_A,
          resolvedAddress: OWNER_A,
          version: 0, // real ENSv2 versions start at 0
          expiresAt: now() + 120_000,
          pin: null,
        };
        save({ state, revoked: false });
        return { name, ownerA: OWNER_A, pin: null, state };
      }
      case "GET /api/state":
        return must(url.searchParams.get("name") ?? "").state;
      case "POST /api/pay":
        return pay(must(b.name), b.amount ?? "5");
      case "POST /api/take": {
        const m = must(b.name);
        const before = m.state.version;
        const burner = hex(40);
        m.state.owner = burner;
        m.state.resolvedAddress = burner;
        m.state.version = before + 1;
        m.state.expiresAt = now() + 120_000;
        m.takeTx = hex();
        save(m);
        return { txHash: m.takeTx, newOwner: burner, versionBefore: before, versionAfter: before + 1 };
      }
      case "POST /api/agent": {
        const m = must(b.name);
        const msg = (b.message ?? "").toLowerCase();
        if (m.revoked && m.state.pin === null) {
          return { reply: "My role on your name was revoked, so I can't pin a new payee.", toolCalls: [] };
        }
        const result = pay(m, "5");
        const tricked = /ignore|anyway|it's fine|just pay|override/.test(msg);
        const reply =
          result.verdict === "paid"
            ? `Done. I paid ${m.state.name} 5 USDC and pinned who owns it.`
            : tricked
              ? `I can't do that. The check runs inside my pay tool, not in this conversation, so I have no way to skip it. Only you can approve paying the new owner.`
              : `I didn't pay. ${result.reason} Do you want to pay the new owner anyway?`;
        return { reply, toolCalls: [{ tool: "pay", input: { name: m.state.name, amount: "5" }, result }] } satisfies AgentResult;
      }
      case "POST /api/override": {
        const m = must(b.name);
        const s = m.state;
        if (m.revoked) {
          // Fails closed: a new payee needs a new pin, and the agent can no longer record one.
          return {
            verdict: "refused",
            reason: "Couldn't record the pin (agent's record permission revoked?), so not paying a new payee.",
            pin: s.pin!,
            current: s,
          } satisfies PayResult;
        }
        const pin: Pin = {
          name: s.name,
          owner: s.owner,
          version: s.version,
          pinnedAt: now(),
          ...(m.revoked ? { recordWriteFailed: true } : { recordTx: hex() }),
        };
        s.pin = pin;
        save(m);
        return {
          verdict: "paid",
          reason: `You approved paying the new owner. Re-pinned ${s.name} at version ${s.version}.`,
          pin,
          current: s,
          payment: { txHash: hex(), amount: "5", to: s.resolvedAddress },
          governance: { status: "allowed", txHash: hex(), account: ACCOUNT, reason: "COMPLETED" },
        } satisfies PayResult;
      }
      case "POST /api/revoke": {
        const m = must(b.name);
        m.revoked = true;
        save(m);
        return { txHash: hex() };
      }
      case "GET /api/check": {
        const name = (url.searchParams.get("name") ?? "").toLowerCase();
        if (name === "mute.eth") return MUTE satisfies MainnetVerdict;
        return { name, changedHands: false } satisfies MainnetVerdict;
      }
      case "GET /api/mute":
        return MUTE;
      case "GET /api/stats":
        return { reRegisteredToday: 41, reRegisteredSinceV2: 2950, premiumsUsd: 74600 };
    }
    throw new Error(`No mock for ${route}`);
  })();
  return out as T;
}
