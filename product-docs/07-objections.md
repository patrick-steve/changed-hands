# Objections, and how we answer them

Each answer is short enough to say out loud.

| Objection | Answer |
|---|---|
| **"ENSv2 already stops expired names resolving."** | During the 28-day grace, yes. Around day 50 the name resolves again, silently, to the new owner, and agents that retry payments pay them. Unmigrated ENSv1 names keep resolving after expiry: mute.eth's v1 registration expired on 16 Aug 2026, and it was re-registered by a new owner on 5 Dec 2026. |
| **"Isn't this a 20-line check?"** | It's 20 lines *because ENSv2 made it possible*, and the obvious 20 lines are wrong: pinning the token ID false-alarms on every role change. Around the check is the real system: a live mainnet lookup, a signed owner override, a governed account that rejects unpinned payees, and pins kept in a delegated, revocable ENS record. A watcher and public verdict names are roadmap. |
| **"Who pays?"** | Agent-payment SDKs and wallets, as a default guard; screening APIs, for the verdict feed; payroll and DAO payout tools; and ENS, for the public good. It costs a few dollars a month to run, so every customer is margin. |
| **"Doesn't MetaMask have this?"** | A 2026 research prototype showed a warning in a MetaMask fork. It never shipped, and it can't help agents, which have no confirm screen. We hold the payment instead of warning, use the ENSv2-native counter, and offer a live lookup anyone can use (public verdict names are roadmap). We cite it. |
| **"How often does it actually happen?"** | About 75 names change hands every day on mainnet. Peer-reviewed data: 2,633 payments went to new owners, averaging ~$1.9K, and dropcatchers averaged $4.7K profit each. |
| **"Can you prove mute.eth's payers paid by name?"** | We show that the name expired and now resolves to a new owner. The IMC study shows people do pay by name, and attackers specifically target names that receive money. |
| **"Why does an agent need this more than a person?"** | An agent never looks, repeats "same as last month", and retries until it succeeds, which is exactly the day-50 trap. It has no confirm screen to warn. |
| **"Can the agent be talked out of it?"** | No. The guard is code inside the pay tool, not a prompt. Overriding needs the owner's signature. *(Demo it.)* |
| **"What about a legitimate sale?"** | A transfer keeps the version, so it's one soft warning and a re-pin. Re-registration after expiry bumps the version, so it's refused. |
| **"Isn't the verdict feed a trusted server?"** | The verdict feed is roadmap, not built. Today's lookup reads the chain live and shows the re-registration transaction, so anyone can recompute it. |
| **"Why Bloxchain?"** | So the agent never holds a blank cheque. The governed account only releases money to the pinned owner, and the rejection is on-chain, not just in our UI. |
