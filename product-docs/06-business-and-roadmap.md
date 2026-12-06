# Business case and roadmap

## The market moment
- **Agents are becoming payers.** x402, ENSIP-31 payment preferences, agent wallets and Visa/Mastercard agent programmes all point to software paying software and people on a schedule. Every one of those rails turns a name into an address at payment time. **None checks whether the name is still owned by the same party.**
- **ENS is the address book of that economy.** It covers millions of names, and ENSv2 went live on mainnet on 27 Oct 2026.
- **The leak is already professional.** About 75 names change hands a day, $74.6K was paid in premiums in 40 days, and single names went for $8,041. Dropcatchers are betting money that payments keep arriving. Every agent that pays by name raises that bet.

## Who pays, and for what

| Customer | Pain | What they buy | Model |
|---|---|---|---|
| **Agent-payment SDKs and agent wallets** (x402 clients, agent kits, smart-account modules) | One misdirected agent payment is a headline and a support ticket | `safePay()` / `safeResolve()` as a default guard | Open-source SDK (adoption) plus a hosted verdict API with SLA |
| **Wallets and transaction-screening APIs** (the Blockaid / Webacy category) | They screen addresses, not name continuity, so this risk is invisible to them | The **verdict feed** (roadmap): "changed hands since X" for any name, in real time | Per-call API pricing, or an x402 pay-per-query endpoint |
| **Teams paying contributors, vendors and payroll to ENS names** (DAOs, crypto payroll tools) | Recurring payments to names that silently change owner | A continuity check in their payout flow | Per-seat or per-payout pricing through payroll partners |
| **ENS DAO** | Expiry pains listed in contracts-v2 #489; trust in "pay a name" | A public-good verdict feed plus the `payee-continuity` standard | Public-goods grant |

**Running cost is tiny (planned).** One watcher, one resolver gateway and public RPCs, so the verdict feed costs a few dollars a month to serve. Any paying customer is margin.

## Why us, why this is defensible
- **First consumer of the ENSv2 version signal.** We know the trap (token ID regenerates on role changes) and the fix (pin the EAC version).
- **Data moat (roadmap):** the watcher would build the history of which names changed hands, when, and from whom. Recovering old owners after ENSv2's Graveyard clears v1 records needs historical indexing that a newcomer has to rebuild.
- **Standards position:** the `payee-continuity` record proposal next to ENSIP-31 puts Soter at the spec level, not just as an app.

## Roadmap
| When | What |
|---|---|
| **This weekend (built)** | Agent guard (Pin / Check / Refuse, signed owner override) + pins in one ENS text record under delegated, revocable access + ENSv2 reader + Bloxchain governed payments (proven on a Sepolia fork) + live mainnet lookup for any `.eth` name |
| **Next (not built)** | 24/7 mainnet watcher + verdicts published as public ENS names + live counters |
| **Next 2 weeks** | PR to viem/ENSjs: `safeResolve(name) → {address, pinnedSince, changedHands}`. Publish the `payee-continuity` ENSIP note. |
| **Next month** | Verdict feed as an x402 pay-per-query endpoint; plug-ins for agent frameworks; a Safe/smart-account module |
| **Next quarter** | Partner with a screening API and a crypto payroll tool. Expand from re-registrations to lookalike names and address poisoning in the same "payee continuity" frame. |

## The pitch to an investor in one breath
*"Agents are about to pay by name at scale. Names change owners 75 times a day, and professionals already pay thousands to catch the money. We're the continuity layer that makes paying a name safe, built on a signal only ENSv2 has and nobody else reads yet."*
