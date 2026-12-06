# Changed Hands — Product Requirements (build PRD)

**Owner:** orchestrator session `-a9` · **Status:** v1, 6 Dec 2026 15:20 UTC+8 · **Freeze:** 22:00 · **Submit:** 00:30

Background, problem and proof: `README.md`, `product-docs/01..07`. This PRD covers only *what we build tonight and how it is split into PRs*.

## 1. Goal
A judge opens one link with no wallet and, in under 3 minutes:
1. watches an AI agent pay `alice-xxxx.demo.eth` (pinned; a Bloxchain governed account **allows** it on Sepolia);
2. takes the name from their own phone (ENSv2 version ticks 0 → 1);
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
  | { kind: 'refuse'; reason: string; code: 'VERSION_CHANGED' | 'UNREGISTERED' | 'EXPIRED' | 'NO_ADDRESS' | 'INVALID_NAME' | 'PIN_WRITE_FAILED' };
export function decide(pin: Pin | null, now: NameSnapshot, nowSec: number): Decision;

export interface NameReader { read(name: string): Promise<NameSnapshot>; }
export interface PinStore   { get(name: string): Promise<Pin | null>; put(pin: Pin): Promise<{ txHash?: Hex }>; }  // store pins via serializePin/parsePin (version as a decimal string)
export interface Payer {     // governed account; returns on-chain outcome either way
  pay(to: Hex, amount: string): Promise<{ status: 'allowed' | 'rejected'; txHash: Hex; account: Hex; reason?: string }>;  // reason: verbatim, e.g. "COMPLETED" / "NotPinned"
  allow(to: Hex): Promise<{ txHash?: Hex }>;   // add the pinned owner's address to the allowlist
  isAllowed(to: Hex): Promise<boolean>;         // the allowlist is GLOBAL (PayeeGate.pinned[to]), not per name
}
export class Guard {
  constructor(deps: { reader: NameReader; store: PinStore; payer: Payer; clock?: () => number /* unix seconds */; attemptOnRefuse?: boolean; overrideSigner?: Hex; chainId?: number /* default 11155111 */ });
  safePay(name: string, amount: string, opts?: { confirmTransfer?: boolean; overrideBy?: { signature: Hex; signer: Hex } }): Promise<SafePayResult>;
}
```
**Names:** ENSIP-15 normalised (viem `normalize`) before anything else. An invalid name → refuse INVALID_NAME. The reader, the pin store and the override message all use the normalised name, and a snapshot or pin for any other name → refuse INVALID_NAME.
**Decision rules** (in order; `version` starts at 0): invalid/mismatched name → refuse INVALID_NAME; unregistered → refuse UNREGISTERED; expired (`expiresAt && expiresAt <= now`) → refuse EXPIRED; no resolved address → refuse NO_ADDRESS; no pin → pin; `BigInt(version) !== BigInt(pin.version)` (pins round-trip through JSON; an unreadable version counts as changed) → refuse VERSION_CHANGED; owner differs (case-insensitive) → warn; else pay.
**Guard semantics:**
- **Pin writes fail closed.** If `store.put` throws while pinning or re-pinning (first payment, address rotation, confirmed transfer, override), refuse with PIN_WRITE_FAILED and call neither `allow` nor `pay`. Paying an already-pinned, unchanged name needs no write, so it keeps working after the owner revokes the agent's record permission.
- **Pay path:** if the pinned address is not allowlisted (e.g. an earlier `allow` failed), call `allow` first. On address rotation, re-pin and allow the new address.
- **Refuse:** never call `allow`. With `attemptOnRefuse` (default true in the demo), submit the attempt to the governed account, which must reject it on-chain. That's the second, independent line of defence and gives us the Bloxchain "rejected" tx. Skip the attempt (and report `attemptSkipped`) when there is no address, the name is invalid, or `payer.isAllowed(to)`: the allowlist is global, so an already-allowlisted payee (e.g. a dropcatcher paid once via another name) would really be paid. If the account allows a refused payment anyway, throw `GuardInvariantError` (with `outcome`, `target` and `decision`).
- **Override:** needs the agent owner's EIP-191 signature (`overrideSigner`) over `soter:override:<chainId>:<name>:<currentOwnerLowercase>:<version>`, built with `overrideMessage()`. Invalid → `OverrideRejectedError`, nothing paid. Valid → re-pin, allow and pay, but only for VERSION_CHANGED or warn; it never unlocks the other refusal codes.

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

## 8. Spike results (15:55). These override earlier docs where they differ
Full notes and runnable simulation scripts: `coordination/private/spike.md` (local only).

**ENS (all GO, verified by time-warped `eth_simulateV1` on real Sepolia contracts; ETHRegistry source = contracts-v2 tag `v2-mainnet-deployment-1`)**
- **Version:** `registry.getState(labelhash)` → `(status, expiry, owner, tokenId, resource)`. **Version = low 32 bits of `resource`.** It starts at **0**, so the demo flip is **0 → 1**, not 1 → 2. Role changes change `tokenId` only. While a name is expired, `resource` already reports the *next* version, so the reader must use `status`: anything not REGISTERED → owner null / refuse.
- **The guard reads the REGISTRY, never just the resolver.** A flipped subname without its own resolver can fall back to the parent resolver and keep resolving to the OLD address. The take flow must set a resolver + address for the new owner, and the reader must take the owner from `getState`.
- **Demo registry:** `VerifiableFactory.deployProxy(UserRegistry impl 0x9BD8a887…366a, salt, initialize(...))`. **Use impl `0x9BD8…`, not `0x0822…`.** `register(label, owner, registry=0, resolver, roles, expiry=now+120)`. "Take this name" = `unregister(label)` + `register(label, burner, …)` for an instant flip. The relayer needs the registrar + unregister roles.
- **Pins:** a per-user **PermissionedResolver** (impl `0x115eb53F…2b2C`). The owner calls `grantSetterRoles(abi.encodeCall(setText,(node,"soter.pins","")), agent)`, so the agent can write ONLY that key. Revoke: `revokeRoles(keccak256(key), 16, agent)`. Permission is per key, so **all pins live in ONE text record `soter.pins` (a JSON map name → {owner, version, resolvedAddress, pinnedAt})**, not one key per name.
- **Top-level .eth on Sepolia:** commit → wait 60 s → register; ≥28 days; paid in ERC-20 (MockUSDC `0x240b0316Df57887DBBE58b586508b19e633a14aa`, public `mint`; NB it also has a public `nuke()`, so re-mint before the demo). 28 days ≈ 0.61 USDC.
- **Universal Resolver** `0xeEeE…EeEe` resolves UserRegistry subnames.

**Bloxchain (FALLBACK)**
- BasicAccount's allowlist is per **target contract + function selector**, not per payee. Design: a ~25-line **`PayeeGate`** contract. The BasicAccount is allowed to call only `PayeeGate.pay(token, to, amount)`; PayeeGate transfers only if `pinned[to]`, otherwise it reverts with `NotPinned(to)`, which shows as a mined, FAILED tx with a readable reason = our on-chain **rejected**. **"The whitelist is the pin."**
- `setPinned(payee, bool)` is owner-only, no timelock. Governance story: **a new payee needs the owner's approval once (at pin time); repeat payments to the same pinned owner are autonomous.** In the demo the backend holds the owner key and approves the first pin automatically, labelled as "owner approved this payee".
- Bloxchain has no native "agent" role. Be honest: the agent proposes, the governed account executes under the owner's policy. Exact signer arrangement per the SDK, decided in PR 7.

**Mainnet (GO, live)**
- mute.eth: v1 registration expired 16 Aug 2026; re-registered 5 Dec 2026, tx `0x3dfc78d7…115c`, by `0x37B6…B86f` (no premium). Previous holder (last holder of the v1 BaseRegistrar token): `0x0C8b…3c5B`. Use **Blockscout** for event lookups (publicnode refuses wide `eth_getLogs`).
- **mute.eth's v2 version is 0.** Today's mainnet re-registrations are v1 names coming into v2, so the counter doesn't move for them. The mainnet verdict uses the **v1 rule** (v1 registration expired and v1 owner ≠ v2 owner). The pitch names both: "ENSv2's version counter for v2 names; v1 history for names arriving from v1."

**Testing without funds:** every write path is tested against a **Hardhat in-process fork of Sepolia** (`hardhat` network forking `SEPOLIA_RPC_URL`, impersonating accounts / `hardhat_setBalance`, `evm_increaseTime` for expiry). Real Sepolia deploys happen once the wallet is funded.
