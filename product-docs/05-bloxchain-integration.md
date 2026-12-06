# Bloxchain integration (ParticleCS: Best Governed Agentic App)

## The one line
**The agent never holds a blank cheque. It pays from a governed account that only lets money go to a name's pinned owner.**

## What the prize asks for, and what we deliver

| Prize requirement | Soter |
|---|---|
| Latest Bloxchain SDK and contracts | `@bloxchain/sdk` 2.0.2 and `@bloxchain/contracts` 2.0.0 (released 2 Dec), official Sepolia deployment |
| At least one **governed Account** | The agent's payment account is a Bloxchain BasicAccount. The agent holds a narrow signing key; the human owner keeps governance. A PayeeGate lets the agent role sign only `pay(address,uint256)`, and a rejection is a `NotPinned` revert recorded as FAILED. |
| Demo shows an **allowed** and a **rejected** action **on-chain** | **Allowed:** payment to `alice.demo.eth`'s pinned owner. **Rejected:** the same payment after `alice` changed hands. Proven on a Sepolia fork; not yet on live Sepolia. |
| FEEDBACK.md + form | Included (see `marketing/07-submission-copy.md`) |

## Why this isn't a side demo
For most teams, allowed-versus-rejected is a toy ("transfer under $10 allowed, over $10 rejected"). **For us it is the product moment itself:** the rejection *is* Soter catching a stranger's name.

Governance gives the guard teeth:
- the AI proposes the payment;
- the governed account enforces the rule;
- the owner holds the override.

## How it works
1. The owner creates the governed account and grants the agent a narrow key. The agent can propose payments; the owner can approve exceptions.
2. The agent's `pay(name, amount)` builds the transfer. The Soter guard attaches the continuity check: does the payee equal the pinned owner, at the pinned ENSv2 version?
3. **Payee matches:** the governed account executes. ✅ **Allowed** on-chain.
4. **Name changed hands:** the governed account **rejects** the action on-chain. ❌ Only an owner signature can release it.

## Build note
Start from Bloxchain's official tutorial, "Your first governed action from code". It already produces one allowed and two rejected transfers through the one-signature path, with no 1-day timelock.

We swap its demo rule for the continuity rule. The payee allowlist is the pinned owner, kept in sync by the guard. Estimated at 1.5–2 h.

How exactly the policy reads the pin (an allowlist updated per pin, or a guard check before broadcast) gets decided in the first hour of this step, from the v2 SDK docs.
