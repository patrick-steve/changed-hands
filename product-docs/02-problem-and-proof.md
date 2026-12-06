# The problem and the proof

Every number here is measured from public chain data or comes from a peer-reviewed paper, and every one can be re-checked. Source data and scripts: `../../research/why/changed-hands-data/` and `../../research/why/H-changed-hands-killtest.md`.

## 1. How the loss happens
1. Alice owns `alice.eth`, which resolves to her wallet. People and agents pay "alice.eth".
2. Alice forgets to renew. The name expires.
3. **ENSv2:** 28 days of grace (nothing resolves), then a 21-day premium that starts at about $100M and halves every day.
   **ENSv1 names that never migrated** keep resolving to the old wallet after expiry, until someone re-registers them.
4. Around day 50 the premium is cheap. **A stranger re-registers `alice.eth` and points it to their wallet.**
5. The next "pay alice.eth" goes to the stranger. The name looks identical, and **no wallet or agent warns you**.

## 2. The scale (ENSv2 mainnet, 27 Oct to 5 Dec 2026)

| Measure | Value |
|---|---|
| New .eth registrations since ENSv2 launch | **4,899** |
| ...that are **expired names being re-registered** | **2,950 (60%)** |
| Re-registrations per day (last 30 days) | **~75** |
| Previous owner on record: went to a **different** owner | **96%** (195 of 203) |
| Names still carrying the old owner's address record in v1 | **170** |
| Premiums paid to grab names early | **$74.6K** in 40 days |
| Largest single premium | **$8,041 for `rate.eth`** (one professional dropcatcher also took `air.eth` $4,490, `machine.eth` $4,261, `fix.eth` $2,389) |

**What it means:** most new .eth "registrations" today are expired names changing hands. Professionals are paying thousands of dollars for names early, which only makes sense if money keeps arriving at them.

## 3. Real cases

### `mute.eth`: changed hands on 5 Dec 2026
| | |
|---|---|
| Previous owner and address | `0x86A41524CB61edd8B115A72Ad9735F8068996688` |
| ENSv1 expiry | 16 Aug 2026 |
| Payments to the previous wallet **after expiry** | **USDC 1,199.88** on 13 Oct (tx `0x846230fc…`) and **USDC 2,241.20** on 20 Oct (tx `0x20572579…`) |
| Earlier payments | 20 ETH (19 Dec 2025) and 10 ETH (29 Dec 2025) |
| Re-registered by | `0x37B60408501068E81248084534eb640fA742B86f` |
| Re-registration tx | `0x3dfc78d71f23719ed69d69bc05165d89de90effb6987fc9eab9dcef7a37e115c` (block 26,566,827) |
| Resolves today to | **The new owner** |

The same previous wallet also lost **`rate.eth`** to a professional dropcatcher on 29 Nov, for an $8,041 premium.

### `8881.eth`: changed hands on 5 Dec 2026
- The previous wallet `0x229F…cF6f` received **USDC 5,804.39** on 19 Sep 2026, plus more USDC payments over the summer.
- It was re-registered by `0xE9b5…FFc5`, who **paid a 67.87 USDC premium to grab it early**. Tx `0x6bb43d39…`.

## 4. The research record
- **ACM IMC 2024, "Panning for gold.eth"** (Muzammil, Wu, Balasubramanian, Nikiforakis): **241K of 3.1M ENS names** re-registered after expiry, and **2,633 misdirected payments from 201 senders, averaging ~$1.9K**. **91% of dropcatchers profited, averaging $4.7K each.** Names whose old wallet received more money were *more likely* to be re-registered: the attackers target paid names.
- The authors call a payer-side warning "a straightforward countermeasure" and note that no major wallet has one.
- **An open issue on ENS's contracts-v2 repo** ([`ensdomains/contracts-v2` #489](https://github.com/ensdomains/contracts-v2/issues/489), a contributor proposal, 28 Oct 2026): *"Getting blindsided by name expiries has been a historical pain point… dropcatching, lookalike addresses, misdirected transfers."* The change it proposes helps owners renew (a session-key rule for auto-renewal). **The payer side is open.**

## 5. Why agents turn a leak into a flood
| A human paying by name | An agent paying by name |
|---|---|
| Might notice a changed avatar or a missing reply | Never looks: it resolves and pays |
| Pays now and then | Pays on a schedule, "same as last month" |
| Gives up when a payment fails | **Retries until it succeeds**, which is exactly when an expired name comes back under a new owner |
| Can be warned by a confirm screen | **Has no confirm screen** |

Agent payment rails (x402, ENSIP-31 payment preferences, agent wallets) all resolve a name to an address at payment time. Nothing in any of them checks whether the name is still owned by the same party.

## 6. The gap nobody has filled
- **No shipping wallet, agent SDK or payment API checks "has this name changed hands since I last paid it?"** That includes MetaMask, Rabby, Safe, Coinbase AgentKit and x402 clients.
- **A 2026 research prototype (EuroSec, "No Wallet for Old Tricks") showed a warning in a MetaMask fork.** It never shipped, and it can't help an agent, which has no screen to warn.
- **No project at ETHGlobal Agentic Markets does this, and none in the showcase ever has.**
