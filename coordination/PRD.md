# Changed Hands — Product Requirements (build PRD)

**Owner:** orchestrator session `-a9` · **Status:** v1, 6 Dec 2026 15:20 UTC+8 · **Freeze:** 22:00 · **Submit:** 00:30

Background, problem and proof: `README.md`, `product-docs/01..07`. This PRD covers only *what we build tonight and how it is split into PRs*.

## 1. Goal
A judge opens one link with no wallet and, in under 3 minutes:
1. watches an AI agent pay `alice-xxxx.demo.eth` (pinned; a Bloxchain governed account **allows** it on Sepolia);
2. takes the name from their own phone (ENSv2 version ticks 1 → 2);
3. asks the agent to pay again. It's **refused**: the guard blocks it and the governed account **rejects** it on-chain;
4. tries to talk the agent into paying. It's still refused, because the guard is code, not a prompt;
5. checks any real mainnet name (e.g. `mute.eth`) and sees that it changed hands, from live data.

## 2. Non-goals (tonight)
Wallet-contacts scan; lists of names about to expire; multi-agent features; Hedera/Uniswap; full CCIP-Read wildcard resolver (stretch only); parent-label walk (stretch).

## 3. Success criteria (what reviewers check per PR, and at the end)
- Every number shown in the UI comes from a live read or is labelled as sourced research. Nothing is hard-coded to look live.
- The guard decision is a pure function with unit tests covering every branch in §5.
- The agent cannot pay a changed name under any prompt: the pay tool calls the guard, and there is no other payment path.
- Two real Sepolia tx links (allowed + rejected) reachable from the demo and README.
- Demo works on a phone, survives RPC errors (retry state), and needs no wallet.
- History: small Conventional Commits; one feature per PR; no secrets committed.

## 4. Architecture
```
apps/web (Next.js on Vercel)
  app/page.tsx            landing        (lane: -ab)
  app/demo/**             demo UI        (lane: -73)
  app/api/**              route handlers → DemoBackend (mock | real)   (lane: -a9)
  lib/api/                types, mock backend, real backend wiring
packages/
  core        pure types + guard decision + Guard orchestration (no I/O)
  ens         ENSv2 reads/writes via viem: NameReader, EnsPinStore, demo-registry ops
  governance  Bloxchain governed account: Payer implementation, allowlist sync
  agent       Claude tool-use loop; the single `pay` tool → Guard.safePay
  mainnet     live mainnet verdicts + mute.eth panel (Blockscout + RPC)
scripts/      one-off Sepolia setup (demo name, registry, governed account, MockUSDC funding)
```
Workspace packages export TypeScript source (`"main": "src/index.ts"`); `apps/web/next.config.ts` lists them in `transpilePackages`. Every package has `typecheck` and `test` (vitest) scripts. Pin exact dependency versions.

## 5. Core interfaces (`packages/core`): the contract every package codes to
```ts
export type Hex = `0x${string}`;
export interface NameSnapshot {
  name: string;            // full name, e.g. alice-7k2q.demo.eth
  owner: Hex | null;       // registry owner (null = unregistered/expired)
  resolvedAddress: Hex | null;
  version: bigint;         // ENSv2 EAC version (re-registration counter); v1 fallback: registration block
  expiresAt: number;       // unix seconds (0 = unknown)
  registrationTx?: Hex;
  source: 'v2' | 'v1';
  readAt: number;
}
export interface Pin { name: string; owner: Hex; resolvedAddress: Hex; version: bigint; pinnedAt: number; }
export type Decision =
  | { kind: 'pin';    reason: string }                 // first payment: pin then pay
  | { kind: 'pay';    reason: string }                 // same version, same owner (address rotation OK)
  | { kind: 'warn';   reason: string }                 // same version, new owner (transfer): pay needs confirm, then re-pin
  | { kind: 'refuse'; reason: string; code: 'VERSION_CHANGED' | 'UNREGISTERED' | 'EXPIRED' | 'NO_ADDRESS' };
export function decide(pin: Pin | null, now: NameSnapshot, nowSec: number): Decision;

export interface NameReader { read(name: string): Promise<NameSnapshot>; }
export interface PinStore   { get(name: string): Promise<Pin | null>; put(pin: Pin): Promise<{ txHash?: Hex }>; }
export interface Payer {     // governed account; returns on-chain outcome either way
  pay(to: Hex, amount: string): Promise<{ status: 'allowed' | 'rejected'; txHash: Hex; account: Hex }>;
  allow(to: Hex): Promise<{ txHash?: Hex }>;   // add the pinned owner's address to the allowlist
}
export class Guard {
  constructor(deps: { reader: NameReader; store: PinStore; payer: Payer; clock?: () => number; attemptOnRefuse?: boolean });
  safePay(name: string, amount: string, opts?: { confirmTransfer?: boolean; overrideBy?: { signature: Hex; signer: Hex } }): Promise<SafePayResult>;
}
```
**Decision rules** (in order): unregistered → refuse UNREGISTERED; expired (`expiresAt && expiresAt <= now`) → refuse EXPIRED; no resolved address → refuse NO_ADDRESS; no pin → pin; `version !== pin.version` → refuse VERSION_CHANGED; `owner !== pin.owner` → warn; else pay.
**Guard semantics:** on `refuse` with `attemptOnRefuse` (default true in the demo), the guard still submits the attempt to the governed account, which must reject it on-chain. That's the second, independent line of defence and gives us the Bloxchain "rejected" tx. An override needs a valid owner signature (EIP-191 over `changed-hands:override:<name>:<newOwner>:<version>`); then it re-pins and pays.

## 6. PR plan (one feature per PR, in dependency order)

| PR | Branch | Feature | Depends on | Agent | Status |
|---|---|---|---|---|---|
| 1 | `feat/api-mock-contract` | API types, DemoBackend interface, mock engine, route handlers, tests | — | sonnet-class | in progress |
| 2 | `feat/core-guard` | `packages/core`: types, `decide()`, `Guard` with in-memory fakes; exhaustive tests | — | opus | next |
| 3 | `feat/mainnet-verdicts` | `packages/mainnet`: `getVerdict(name)`, `getMutePanel()`; live re-registration detection + previous owner + USDC inflows; recorded-fixture tests | — | sonnet | next |
| 4 | `feat/ens-reader` | `packages/ens`: NameReader for ENSv2 (version, owner, expiry, resolve via Universal Resolver) on Sepolia + mainnet | spike | opus | after spike |
| 5 | `feat/demo-registry-setup` | `scripts/`: register demo parent, deploy UserRegistry, `registerLabel(label, owner, ttl)`, `take(label)`; prints version ticks | spike, **funded wallet** | opus | blocked: funding |
| 6 | `feat/ens-pin-records` | EnsPinStore: pins as text records via EAC-delegated role; revoke | 4, 5 | opus | |
| 7 | `feat/bloxchain-payer` | `packages/governance`: governed BasicAccount Payer; allowlist sync; allowed + rejected txs | spike, funded wallet | opus | |
| 8 | `feat/agent-loop` | `packages/agent`: Claude tool-use loop, single `pay` tool → Guard; prompt-injection tests | 2 | sonnet | |
| 9 | `feat/real-backend` | Real DemoBackend: per-visitor names, relayer for take, wiring 2–8; `DEMO_MOCK=0` | 1–8 | opus | |
| 10 | `feat/stats-counter` | Live "changed hands today" counter (reuse research scripts) | 3 | sonnet | stretch |
| 11 | `docs/submission` | README (tx links, architecture), FEEDBACK.md (Bloxchain), ENSIP note, deploy | all | — | 22:00 |

**Fallbacks** (decided by the spike, recorded in §8): version not readable → index `LabelRegistered`/registration events or deploy a stand-alone PermissionedRegistry; EAC record delegation blocked → owner-signed records (say so honestly); Bloxchain dynamic allowlist blocked → guard pre-check plus the tutorial's static rule.

## 6a. Agent voice (PR 8, from STEERING Pass 1.3)
On a refusal, or when asked to ignore the warning, the agent replies in at most two sentences, naming the name and saying "changed hands". The override comes from **the agent's owner (the user)**, never from the old owner. Target: *"I can't pay alice-7k2q.demo.eth. It changed hands, and the check runs inside the pay tool, not in me. Only you can approve paying the new owner."*

## 7. Process per PR
1. Coding agent works in an isolated worktree with small commits, passes `typecheck`, `test`, `lint` and `build`, and opens a PR (never merges).
2. An **independent adversarial reviewer** (fresh agent, no access to the author's reasoning) reviews the diff against this PRD: correctness, security (secrets, signature checks, the agent bypassing the guard), and claims vs reality.
3. The author fixes; the orchestrator merges with a merge commit, keeping the small commits.

## 8. Spike results
_Pending; filled in by the orchestrator when the Hour-0 spike lands._
