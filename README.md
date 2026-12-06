# Changed Hands

**Names change hands. Your agent notices.**

75 ENS names change hands every day. When an AI agent pays by name, the next payment goes to whoever re-registered it, and nothing warns the agent. Changed Hands is the guard that stops that payment and asks you first.

Built for **ETHGlobal Agentic Markets** (Dec 2026).
- **Partner tracks:** ENS (Best Integration of AI Agents with ENSv2) and ParticleCS (Best Governed Agentic App with Bloxchain).
- **Also entered:** the ETHGlobal finalist round.

## Folders

| Folder | What's inside |
|---|---|
| [`product-docs/`](product-docs/) | What the product is, the problem and proof, how it works, the ENS and Bloxchain integrations, the business case, objections, and the build plan |
| [`marketing/`](marketing/) | Positioning, the 3-minute video script, the 4-minute live pitch, slides, surprise moments, judge Q&A, submission copy, and the recording checklist |

## The 10-second version

- **Problem:** ENS names expire, and strangers buy them back to catch the payments that keep arriving. Agents that pay "same as last month" walk straight into it.
- **Proof:** on 5 Dec 2026 a stranger re-registered `mute.eth`. Its previous owner's wallet received $3,441 in USDC in October. Any payment to "mute.eth" now goes to the new owner.
- **Product:**
  - **Pin** the owner the first time your agent pays a name.
  - **Check** every later payment against ENSv2's version counter.
  - **Refuse** and ask you if the name changed hands.
  - **Publish** every mainnet re-registration as a public ENS warning that any wallet can read.
- **Why it wins:** it's ENSv2-native, it's live on real mainnet data, nobody else is building it, and the judge can try to steal a name and watch the agent refuse.

## Research trail
The evidence behind every number is in `../research/why/`:
- `H-changed-hands-killtest.md`: live mainnet data;
- `J-changed-hands-presentation.md`: the presentation plan;
- `G3-finalist.md`: how the idea was found;
- `D-why-winners-won.md`: the winner patterns.
