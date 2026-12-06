# Soter

**Don't let your agent pay a stranger.** Know who you're paying.

Soter stops AI agents from paying an ENS name after it has expired and been re-registered by someone else. About 75 expired .eth names are re-registered every day, and where the previous owner is on record, 96% go to someone new. On 5 December 2026 `mute.eth`, which had lapsed in August, became one of them: it now resolves to a stranger.

**▶ Try it:** https://soter-roan.vercel.app/demo. Steal a name from our agent and watch it refuse to pay you. Real Sepolia transactions, no wallet needed, a few minutes.
**🎬 Video (2:47):** https://youtu.be/upqQrQUx_Ho

Built at **ETHGlobal Agentic Markets** (Dec 2026) for **ENS: Best Integration of AI Agents with ENSv2** and **Bloxchain (ParticleCS): Best Governed Agentic App**.

---

## The 10-second version

- **Problem:** ENS names expire, and strangers re-register them to catch the payments that keep arriving. An agent told to pay "the same as last month" sends money to whoever owns the name now, with no warning.
- **Proof:** on 5 Dec 2026 a different wallet re-registered [`mute.eth`](https://etherscan.io/tx/0x3dfc78d71f23719ed69d69bc05165d89de90effb6987fc9eab9dcef7a37e115c). It had lapsed in August, and it now resolves to the new owner. An agent still paying "mute.eth" pays a stranger.
- **Product:**
  - **Pin** the owner and ENSv2 version the first time your agent pays a name.
  - **Check** the registry owner and version before every later payment.
  - **Refuse and ask you** if the name changed hands.
  - **Look up any name:** type any .eth name and see whether it changed hands, read live from mainnet.
- **Why it's different:** other agent guards ask *"is this address bad?"*. Soter asks *"is this name still the party I paid before?"* That's a different attack, and it relies on a signal only ENSv2 provides: the version counter, which moves only on re-registration. (On mainnet so far, every re-registration has been a v1 name arriving in v2, so Soter reads its v1 history there; the counter ticks live in the Sepolia demo.)

## Use it today

| Who | How |
|---|---|
| **Anyone** | Check a name before you pay it, and share the result: [soter-roan.vercel.app/check/rate.eth](https://soter-roan.vercel.app/check/rate.eth) |
| **Any agent, app or no-code tool** | One public URL (CORS open): `curl "https://soter-roan.vercel.app/api/check?name=rate.eth"` returns `changedHands`, the previous and new owner, and the re-registration tx |
| **Claude and other AI assistants** | Add Soter as a custom connector (MCP, no install, no key): `https://soter-roan.vercel.app/api/mcp`. Its `check_ens_name` tool tells the assistant not to pay a name that changed hands |
| **Builders** | Put the full guard inside your agent's pay tool (pin, check, refuse, owner override) |

```ts
const guard = new Guard({
  reader: createNameReader({ client }),   // registry owner + ENSv2 version
  store:  new EnsPinStore({ /* … */ }),   // pins in your own ENS text record
  payer:  createGovernedPayer({ /* … */ }), // or your own wallet payer
});
const { verdict } = await guard.safePay("alice.eth", "5"); // "paid" | "warn" | "refused"
```
The packages live in this repo (`packages/core`, `packages/ens`, `packages/governance`) and aren't published to npm yet.

## How it works

| Step | What happens | ENS / chain primitive |
|---|---|---|
| **Pin** | The first payment to a name records its owner and ENSv2 version | `PermissionedRegistry` EAC version |
| **Check** | Every later payment re-reads the registry owner and version. Names still arriving from ENSv1 are checked against their v1 history | registry owner + version; v1 BaseRegistrar history |
| **Refuse** | If the name changed hands, the payment stops and you're asked. The check lives in the pay tool, so no prompt can talk the agent past it | guard inside the agent's single `pay` tool |
| **Govern** | Payments run from a Bloxchain governed account that pays only pinned payees. A changed name is rejected on-chain | Bloxchain governed account + `PayeeGate` |

**Why not pin the token ID?** In ENSv2 the token ID regenerates on every role grant or revoke, so a guard that pinned it would raise false alarms all the time. The EAC version changes only when a name is unregistered or re-registered.

**Sold rather than expired?** A name transferred to a new owner without being re-registered keeps its version, so Soter doesn't refuse it outright: it warns and asks you to confirm before paying.

**Why not just check the address?** Owners must be able to rotate wallets. And after a takeover, a name can keep resolving to the old address until the new owner changes it. Soter checks who *owns* the name, not just where it points.

**The agent** is Claude (`claude-sonnet-5-5`) in a tool-use loop with a single `pay(name, amount)` tool. The guard runs inside the tool, outside the model: the model can't pass overrides, there's one payment per message, a timeout can't double-pay, and whenever money moves the reply is deterministic, so the model can't claim it paid. Without an API key it falls back to a strict rule-based parser.

**Hardened:**
- ENSIP-15 normalisation before every check.
- Fails closed if a pin can't be recorded.
- A refusal is recorded on-chain as a rejected attempt only when the target isn't an approved payee, so a refused payment can never move money.
- Owner overrides are EIP-191 signatures bound to chain, name, owner and version.
- Concurrent payments are serialised.
- The guard has 111 tests, the agent loop 98 and the Bloxchain governed account 19 fork tests. Every guard, chain and agent package went through independent adversarial review before merging.

## ENS: Best Integration of AI Agents with ENSv2

**A raw address can't tell you it changed hands. An ENSv2 name can.** Soter makes ENS the continuity signal for agent payments. Delete ENS and there is nothing left to check.

- **Owner from the registry, never the resolver;** the ENSv2 version counter is the "changed hands" signal. For subnames every ancestor is checked, so re-registering a *parent* name trips the guard too. The demo shows it tick `0 → 1` live on Sepolia when you steal the name ([example re-registration](https://sepolia.etherscan.io/tx/0x4e1cbdb641aaf6a4aff0d68685b9934075dd97201f4bf68b3a6de1f59129c549)).
- **Enhanced Access Control:** the agent keeps its pins in one text record, `soter.pins`, in your own ENS name. It writes them through a role scoped to that single key, and one revoke stops it pinning anyone new. A corrupt record fails closed. (61 unit + 16 fork tests.)
- **Registered on Sepolia:** `soter-demo.eth`, with its own [UserRegistry](https://sepolia.etherscan.io/address/0xF57ac7B063b0BAA88841fb087A4707E4e424038d), [PermissionedResolver](https://sepolia.etherscan.io/address/0xA5C3C85d961FFeFBe79c661b3F9c342531cBCbc9) and the agent's `soter.pins` role. Every demo visitor gets a fresh subname.
- **Real mainnet data, nothing hard-coded:** the mute.eth panel and the "check any name" box read mainnet live. Try `rate.eth` (changed hands) and `vitalik.eth` (not changed).
- **Context:** an [open issue on ENS's contracts-v2 repo (#489)](https://github.com/ensdomains/contracts-v2/issues/489) lists "dropcatching, lookalike addresses, misdirected transfers" as pains of name expiry. The change it proposes helps owners renew. Soter covers the people paying them.
- **Integration lines:**
  - guard [`decide()`](packages/core/src/decide.ts#L72)
  - ENS [registry owner + version reader](packages/ens/src/reader.ts#L53), [parent-version fold](packages/ens/src/state.ts#L79)
  - [pins record](packages/ens/src/pin-map.ts) and [EAC pin role grant/revoke](packages/ens/src/pin-role.ts#L33)
  - [mainnet history check](packages/mainnet/src/verdict.ts#L162)

## Bloxchain: Best Governed Agentic App

**The agent never holds a blank cheque.** The agent proposes; the governed account enforces the owner's policy. The policy is one rule: pay only pinned payees.

One real demo run on Sepolia ([governed account](https://sepolia.etherscan.io/address/0xA452aD5f5a221C9e384EBe3BCE06bC24c8aD5296) · [PayeeGate](https://sepolia.etherscan.io/address/0xaE9C1217Bf79ada7DAaba598A25eA469e4ba7680)):

| Action | Result | Sepolia tx |
|---|---|---|
| Owner approves Alice as a payee (once) | `setPinned` | [0xd534…d9bd](https://sepolia.etherscan.io/tx/0xd534314c4c02f4c3330ef1426327f3f30a5ee8ed5b22192a295e0042b658d9bd) |
| Agent pays Alice's pinned owner 5 test USDC | ✅ **Allowed** (`COMPLETED`) | [0xfa1c…b680](https://sepolia.etherscan.io/tx/0xfa1c26e3c3eecfa7c340fb4e829c79baea6498ffe3b5ce799a3a8be51f52b680) |
| Alice's name is re-registered to a new wallet | version 0 → 1 | [0x4e1c…c549](https://sepolia.etherscan.io/tx/0x4e1cbdb641aaf6a4aff0d68685b9934075dd97201f4bf68b3a6de1f59129c549) |
| Agent is told to pay Alice again | ❌ **Rejected** (mined; inner call reverted `NotPinned`, no transfer) | [0x79ee…81e9](https://sepolia.etherscan.io/tx/0x79ee75f601b7d292ae959da1cef2a35eb649f33e1f814f6a477c85abe7e281e9) |

- Built on `@bloxchain/sdk` 2.0.2 and the stock Bloxchain contracts, plus a small [`PayeeGate`](packages/governance/contracts/PayeeGate.sol#L49). The governed account can call only `PayeeGate.pay`, and the agent's custom role can sign only `pay(address,uint256)`. Real failures (overdraft, gas) are never mislabelled as rejections. 19/19 fork tests against the real Bloxchain factory.
- For us, the rejection isn't a toy rule. It *is* the product: Soter catching a stranger's name, enforced by the contract instead of our UI.
- Feedback: [FEEDBACK.md](FEEDBACK.md)

## Run it locally
```bash
pnpm install          # pnpm 9, Node 22
pnpm -r test          # every package's unit tests
pnpm --filter web dev # http://localhost:3000 (demo on the mock backend)
```
The mainnet check works with no keys. To run the demo on Sepolia, see [`coordination/RUNBOOK.md`](coordination/RUNBOOK.md#running-the-live-demo).

## Prior art and credit
- Muzammil et al., ["Panning for gold.eth"](https://doi.org/10.1145/3646547.3689009), ACM IMC 2024: 2,633 misdirected payments to re-registered names, averaging ~$1.9K.
- Muzammil, Shah, Nikiforakis, "No Wallet for Old Tricks", EuroSec 2026: a research prototype of wallet warnings that never shipped. We extend the idea to agents, which have no confirm screen, and hold the payment instead of warning.
- Built with ENS `contracts-v2`, viem, `@bloxchain/sdk`, Next.js and Claude.
