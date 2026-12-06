# Bloxchain SDK v2: developer feedback

From building Changed Hands' governed payment account for ETHGlobal Agentic Markets (Dec 2026).
Versions: `@bloxchain/sdk` **2.0.2**, `@bloxchain/contracts` **2.0.0**, official CreateX catalog
`createx-v1.1.0` on Sepolia (BasicFactory `0xd0B7…8Da8`, BasicAccount implementation `0xcD82…7402`).

**What we built:** an AI agent pays from a Bloxchain `BasicAccount`. The account's whitelist allows
exactly one call, `PayeeGate.pay(to, amount)`. PayeeGate is our ~55-line contract that pays, in one
token fixed at deployment, only payees the human owner has pinned. The agent holds a narrow key: it can sign and submit that one
call. A payment to an unpinned address is mined, and the account records it as `FAILED` with
`NotPinned(to)`. That is our on-chain "rejected". Code: `packages/governance`.

## What worked well

- **The official mint is easy to adopt.** `resolveOfficialNetwork` → `getOfficialBasicMint` →
  `BasicFactory.cloneBloxDeterministic` → `predictClone`/`isClone` gave us an idempotent setup on the
  first try. The catalog's per-network gas overlay (Sepolia: 100M send limit under Glamsterdam) and
  `basicFactorySendGasLimit` meant we never guessed a gas number.
- **The request-and-approve meta-transaction is the right primitive for agents.** One owner (or role)
  signature, a broadcaster submits, no timelock. The EIP-712 domain is documented exactly, and
  `MetaTransactionSigner.signMetaTransactionWithWallet` worked unchanged with viem local accounts.
- **An inner failure is a first-class, mined outcome.** When the target reverts, the outer transaction
  still succeeds, the record goes to `FAILED`, and `TxExecutionResult` carries the revert data.
  `readInnerOutcomes(receipt, { abi })` decoded our custom error with no extra work. This is what makes
  an on-chain "rejected" possible at all, and it is the feature we would show other teams first.
- **The docs are candid.** "Whitelist is not permission", "A mined receipt is not a result",
  "Registry views are permissioned", and the M-1 gas note each saved us a debugging session. The
  sentence "a whitelist is not a spend limit" is exactly the warning an agent builder needs.
- **`flowReadiness` and named reverts** (`SignerNotAuthorized`, `NoPermission`,
  `TargetNotWhitelisted`, `HandlerForSelectorMismatch`) made misconfiguration loud before it cost gas.
- **Runtime RBAC is enough to build an "agent" key.** A custom role with only
  `SIGN_META_REQUEST_AND_APPROVE` on one selector, plus the handler it arrives through, gives a key
  that can do exactly one thing.

## Friction

1. **No payee (argument-level) policy.** The guard checks `(target, selector)` only. For payments
   the question that matters is *to whom*, and today the answer is "any address the call names". We
   had to write and deploy a gate contract to express "only these payees". A built-in recipient
   allowlist for ERC-20 `transfer` (the `ATTACHED_PAYMENT_RECIPIENT` machinery already exists, but
   BasicAccount disables it) or a calldata-predicate hook (`_postActionHook` is empty and not
   overridable on a clone) would remove the extra contract.
2. **No native agent role.** Owner / Broadcaster / Recovery map well to humans and relayers, not to
   an autonomous agent. We built one from RuntimeRBAC (create role, add wallet, two grants). A
   documented "delegate signer for these selectors" recipe, or a template role, would make the
   governed-agent story much easier to tell honestly.
3. **One grant cannot hold both meta-sign and meta-execute** (`ConflictingMetaTxPermissions`), but
   one *wallet* may hold both through two roles. That is what we did (agent = broadcaster + agent
   role), and the engine accepts it: we checked on the fork. The docs do not say whether this is
   intended. If it is not, an agent setup needs a second funded key.
4. **Custom selectors need three things in two batches.** `REGISTER_FUNCTION` and whitelist in a guard
   batch, then grants in a role batch, with `handlerForSelectors` set to the selector itself
   (self-registered schemas run strict mode). The JSDoc on `encodeAddFunctionToRole` explains this
   well. The guide shows only the built-in `transfer` path, so we found it in source first.
5. **The outer gas estimate can starve the inner call.** Because an inner failure does not revert the
   outer transaction, `eth_estimateGas` can return a limit at which the target call runs out of gas.
   That mines a `FAILED` record for the wrong reason. We skip the estimate: the outer gas is the inner
   `gasLimit` (500k for `pay`) plus a fixed 2M overhead. Our payer also treats only `NotPinned` as a
   rejection; any other `FAILED` record (out of gas, empty balance) throws instead of looking like
   policy. A helper or a doc note next to `requestAndApproveExecution` would prevent silent false
   rejections.
6. **Approving a spender is itself a governed call** with its own schema registration, whitelist entry
   and grant pair. Correct, but it is a fourth batch-shaped step before the first payment. To keep the
   demo to one such step, setup approves the gate for `maxUint256` once. That is a demo
   simplification: the gate can only be called by the account, pays only pinned payees and only in its
   fixed token, but there is no per-payment or total cap. A production setup would approve a budget
   or add a cap to the gate.
7. **Testing without a funded wallet.** We exercised the official factory and account on an
   in-process Hardhat fork of Sepolia. It works, with three caveats:
   - Sepolia's catalog asks for a 100M-gas mint send (Glamsterdam). A local EVM enforcing the
     EIP-7825 2^24 cap refuses that, so we fork with `hardfork: 'prague'` and a 120M block gas limit.
     A one-line note in the docs on testing the mint locally would help.
   - The fork re-fetches the same remote state on every call, and a Bloxchain meta-transaction
     touches a lot of it. Against a public RPC that took about 5 minutes per transaction until we
     added a caching proxy. This is a Hardhat issue, but anyone testing Bloxchain on a fork will hit it.
   - Public RPCs prune state after roughly a day, so a hard-coded fork block rots. We pin one at the
     start of each run.

## Docs gaps

- A worked example of a **custom function** end to end (register → whitelist → grant → call), not only
  the built-in ERC-20 transfer.
- A **"governed agent" guide**: which role holds what, what the agent can and cannot do, and how the
  owner revokes it (`REVOKE_WALLET`).
- **How to read a rejection**: `readInnerOutcomes` and `TxExecutionResult` deserve a section in
  getting-started, because "the tx succeeded but the action failed" surprises first-time readers.
- Recipient / amount policy: state plainly that it is out of scope today, and point to a gate-contract
  pattern like ours.

## Would we use it again?

Yes. Separating who decides (owner policy) from who acts (agent key), with failures recorded on
chain, is the right shape for agent payments. The one thing we would ask for is argument-level policy,
so that "pay only these people" does not need a contract of its own.
