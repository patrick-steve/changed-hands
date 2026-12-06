# Soter

**Names change hands. Your agent notices.**

Soter stops AI agents from paying an ENS name after it has expired and been re-registered by someone else. About 75 .eth names change hands every day. On 5 December 2026 `mute.eth`, which had lapsed in August, became one of them: it now resolves to a stranger.

**▶ Try it:** https://soter-roan.vercel.app/demo. Steal a name from our agent and watch it refuse to pay you. no wallet needed, about 60 seconds.

Built at **ETHGlobal Agentic Markets** (Dec 2026) for **ENS: Best Integration of AI Agents with ENSv2** and **Bloxchain (ParticleCS): Best Governed Agentic App**.

---

## The 10-second version

- **Problem:** ENS names expire, and strangers re-register them to catch the payments that keep arriving. An agent told to pay "the same as last month" sends money to whoever owns the name now, with no warning.
- **Proof:** on 5 Dec 2026 a stranger re-registered [`mute.eth`](https://etherscan.io/tx/0x3dfc78d71f23719ed69d69bc05165d89de90effb6987fc9eab9dcef7a37e115c). It had lapsed in August, and it now resolves to the new owner. An agent still paying "mute.eth" pays a stranger.
- **Product:**
  - **Pin** the owner and ENSv2 version the first time your agent pays a name.
  - **Check** the registry owner and version before every later payment.
  - **Refuse and ask you** if the name changed hands.
  - **Look up any name:** type any .eth name and see whether it changed hands, read live from mainnet.
- **Why it's different:** other agent guards ask *"is this address bad?"*. Soter asks *"is this name still the party I paid before?"* That's a different attack, and it relies on a signal only ENSv2 provides.

## How it works

| Step | What happens | ENS / chain primitive |
|---|---|---|
| **Pin** | The first payment to a name records its owner and ENSv2 version | `PermissionedRegistry` EAC version |
| **Check** | Every later payment re-reads the registry owner and version. Names still arriving from ENSv1 are checked against their v1 history | registry owner + version; v1 BaseRegistrar history |
| **Refuse** | If the name changed hands, the payment stops and you're asked. The check lives in the pay tool, so no prompt can talk the agent past it | guard inside the agent's single `pay` tool |
| **Govern** | Payments run from a Bloxchain governed account that pays only pinned payees. A changed name is rejected on-chain | Bloxchain governed account + `PayeeGate` |

**Why not pin the token ID?** In ENSv2 the token ID regenerates on every role grant or revoke, so a guard that pinned it would raise false alarms all the time. The EAC version changes only when a name is unregistered or re-registered.

**Why not just check the address?** Owners must be able to rotate wallets. And after a takeover, a name can keep resolving to the old address until the new owner changes it. Soter checks who *owns* the name, not just where it points.

**Hardened:**
- ENSIP-15 normalisation before every check.
- Fails closed if a pin can't be recorded.
- No on-chain attempt is ever sent to an address that is already whitelisted.
- Owner overrides are EIP-191 signatures bound to chain, name, owner and version.
- Concurrent payments are serialised.
- The guard has 111 tests, the agent loop 98, ENS 56 + 16 fork tests and the Bloxchain governed account 19 fork tests. Every guard, chain and agent package went through independent adversarial review before merging.

## ENS: Best Integration of AI Agents with ENSv2

**A raw address can't tell you it changed hands. An ENSv2 name can.** Soter makes ENS the continuity signal for agent payments. Delete ENS and there is nothing left to check.

- **Owner from the registry, never the resolver;** the ENSv2 version counter is the "changed hands" signal. For subnames every ancestor is checked, so re-registering a *parent* name trips the guard too. The demo shows it tick `0 → 1` when you steal the name.
- **Enhanced Access Control:** the agent keeps its pins in one text record, `soter.pins`, in your own ENS name. It writes them through a role scoped to that single key, and one revoke stops it pinning anyone new. A corrupt record fails closed. (56 unit + 16 fork tests.)
- **Real mainnet data, nothing hard-coded:** the mute.eth panel and the "check any name" box read mainnet live. Try `rate.eth` (changed hands) and `vitalik.eth` (not changed).
- **Context:** an [open issue on ENS's contracts-v2 repo (#489)](https://github.com/ensdomains/contracts-v2/issues/489) lists "dropcatching, lookalike addresses, misdirected transfers" as pains of name expiry. The change it proposes helps owners renew. Soter covers the people paying them.
- **Integration lines:** [guard `decide()`](packages/core/src/decide.ts#L72) · [ENSv2 owner + version reader](packages/ens/src/reader.ts#L53) · [`soter.pins` writer](packages/ens/src/pin-store.ts#L102) · [mainnet history](packages/mainnet/src/verdict.ts#L162)

## Bloxchain: Best Governed Agentic App

**The agent never holds a blank cheque.** The agent proposes; the governed account enforces the owner's policy. The policy is one rule: pay only pinned payees.

| Action | Result |
|---|---|
| Owner approves Alice as a payee (once) | `setPinned`, through the account's governance |
| Agent pays Alice's pinned owner | ✅ **Allowed** (`COMPLETED`) |
| Agent tries to pay after Alice's name changed hands | ❌ **Rejected**: the tx is mined, the inner call reverts `NotPinned(0x…)` and the account records it `FAILED` |

Both outcomes are proven against the real Bloxchain factory on a Sepolia fork ([`governed-payer.fork.test.ts`](packages/governance/test/governed-payer.fork.test.ts)).

- Built on `@bloxchain/sdk` 2.0.2 and the stock Bloxchain contracts, plus a small [`PayeeGate`](packages/governance/contracts/PayeeGate.sol). The governed account can call only `PayeeGate.pay`, and the agent's custom role can sign only `pay(address,uint256)`. Real failures (overdraft, gas) are never mislabelled as rejections. 19/19 fork tests against the real Bloxchain factory.
- For us, the rejection isn't a toy rule. It *is* the product: Soter catching a stranger's name, enforced by the contract instead of our UI.
- Feedback: [FEEDBACK.md](FEEDBACK.md)

## Run it locally
```bash
pnpm install          # pnpm 9, Node 22
pnpm -r test          # every package's unit tests
pnpm --filter web dev # http://localhost:3000 (demo on the mock backend)
```
The mainnet check works with no keys. To run the demo on Sepolia, see [`coordination/RUNBOOK.md`](coordination/RUNBOOK.md#running-the-live-demo).

## Repo map
| Path | What |
|---|---|
| [`packages/core`](packages/core) | The guard: pin, check, refuse; signed overrides |
| [`packages/ens`](packages/ens) | ENSv2 reader, `soter.pins` record store, demo registry + Sepolia setup |
| [`packages/governance`](packages/governance) | Bloxchain governed payer + `PayeeGate` |
| [`packages/agent`](packages/agent) | The payment agent: one `pay` tool that always goes through the guard |
| [`packages/mainnet`](packages/mainnet) | Live mainnet verdicts ("did this name change hands?") |
| [`apps/web`](apps/web) | Landing page, demo and API routes |
| [`coordination`](coordination) | PRD, API contract, runbook |

## Prior art and credit
- Muzammil et al., ["Panning for gold.eth"](https://doi.org/10.1145/3646547.3689009), ACM IMC 2024: 2,633 misdirected payments to re-registered names, averaging ~$1.9K.
- Muzammil, Shah, Nikiforakis, "No Wallet for Old Tricks", EuroSec 2026: a research prototype of wallet warnings that never shipped. We extend the idea to agents, which have no confirm screen, and hold the payment instead of warning.
- Built with ENS `contracts-v2`, viem, `@bloxchain/sdk`, Next.js.
