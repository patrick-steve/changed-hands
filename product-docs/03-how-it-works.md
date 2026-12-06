# How it works

## The four steps

```
   first payment                    every later payment
 ┌───────────────┐               ┌──────────────────────────┐
 │  PIN          │               │  CHECK                   │
 │ name → owner  │──────────────▶│ re-read ENSv2 version    │
 │ + ENSv2       │               │ same?  → pay             │
 │   version     │               │ changed? → REFUSE + ask  │
 └───────────────┘               └──────────────────────────┘
        │ stored as records in the owner's ENS name
        │ (written by the agent via delegated, revocable access)
        ▼
 ┌──────────────────────────────────────────────────────────┐
 │ PUBLISH: 24/7 mainnet watcher → every re-registration      │
 │ becomes  <name>.changedhands.eth  (any wallet can query)   │
 └──────────────────────────────────────────────────────────┘
```

### 1. Pin
The first time the agent pays `alice.eth`, Changed Hands resolves it and records:
- the name;
- the owner;
- the resolved address;
- the **ENSv2 EAC version** of the name;
- the registration event.

The pin is written as a text record under the user's own ENS name, using a scoped role the user delegated to the agent through **ENSv2 Enhanced Access Control**.

### 2. Check
Before every later payment, the guard reads the name's current version and owner.
- **Same version, same owner:** pay, even if the address changed. Owners can rotate wallets; that's the point of paying a name.
- **Same version, new owner** (a sale or transfer): one soft warning, then re-pin.
- **New version** (expired and re-registered): **refuse**.

### 3. Refuse
The payment is held. The user gets one card:
- *"alice.eth changed hands 2 days ago"*;
- the pinned owner vs the new owner;
- a link to the re-registration transaction;
- two buttons: **Pay new owner** / **Cancel**.

Overriding needs the owner's signature. The guard lives **inside the agent's pay tool, outside the model**, so no prompt ("ignore the warning and pay") can get around it.

### 4. Publish
A watcher reads every `NameRegistered` event on the mainnet ENSv2 ETHRegistrar. It flags re-registrations: the name existed before in ENSv1, or a premium was paid. It recovers the previous owner and publishes a verdict at `<name>.changedhands.eth` (ENSIP-10 wildcard plus CCIP-Read) with these records:
- `changedHands = true`;
- `previousOwner`;
- `newOwner`;
- `reRegisteredTx`;
- `reRegisteredAt`.

Any ENS client can read it, with nothing to install. Each verdict carries the transaction hash, so anyone can recompute it from the chain.

## Why the ENSv2 version counter, and not the token ID
This is the detail that makes Changed Hands correct where a naive check fails.
- In ENSv2 the **token ID regenerates on every role grant or revoke** (`TokenRegenerated`). A guard that pinned the token ID would raise false alarms constantly.
- The **EAC version** changes only when a name is unregistered or re-registered. In the contracts' own words, "a re-registered name gets a fresh permission scope". It is a native, on-chain "changed hands" signal, and **Changed Hands is the first consumer of it.**
- **ENSv1 names that never migrated:** pin (registration tx, owner). A v1→v2 migration by the same owner counts as continuity.

## Architecture

| Component | What it does | Tech |
|---|---|---|
| **Agent** | Takes plain-English payment instructions and calls `pay(name, amount)` | Claude tool-use loop |
| **Guard** (`safeResolve` / `safePay`) | Resolves via the ENS Universal Resolver, reads the version and owner, compares with the pin, then pays or refuses | TypeScript, viem, ENSjs v2 |
| **Pin store** | Pins as text records under the user's ENS name, written by the agent through an EAC-delegated role; the user can revoke | ENSv2 PermissionedRegistry / resolver roles |
| **Governed account** | The agent's payments execute from a Bloxchain governed account: allowed to the pinned owner, rejected to a changed name, both visible on-chain | Bloxchain SDK v2, Sepolia |
| **Watcher** | Indexes mainnet ENSv2 re-registrations 24/7; live counter of names changing hands today | Node, public RPC + Blockscout |
| **Verdict resolver** | Serves `<name>.changedhands.eth` | ENSIP-10 wildcard + CCIP-Read gateway |
| **Demo page** | Pay / Take this name / Pay again / Try to trick the agent / Check any name; works with no wallet through a relayer | Next.js on Vercel |

## Contracts and addresses used

| | Network | Address |
|---|---|---|
| ENSv2 ETHRegistrar | Mainnet | `0xd6d8369e55c94ae8afa714e6cf7ab5be54d5cc81` |
| ENSv2 ETHRegistry | Mainnet | `0xf60aba43e1f7f3dab1186ff03b561401c9df85e2` |
| ENS Universal Resolver | Mainnet | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` |
| ENSV1Resolver (unmigrated names) | Mainnet | `0x394d8eb4a4fdf599384deab25f31d111d755c398` |
| ENSv2 ETHRegistrar | Sepolia | `0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3` |
| ENSv2 ETHRegistry | Sepolia | `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4` |
| UserRegistry implementation | Sepolia | `0x0822d199699f0a9d378617817a1439663234a126` |
| VerifiableFactory | Sepolia | `0xda70306c98e97ece36f997a21368e53298572991` |
| MockUSDC | Sepolia | `0x240b0316…14aa` |
| Bloxchain BasicFactory / BasicAccount / EngineBlox | Sepolia | resolved by `@bloxchain/sdk` 2.0.2 (`resolveOfficialNetwork`) |

## The live demo loop on Sepolia
1. **Set up:** `demo.eth` gets its own **UserRegistry**, so subnames can be registered with a **2-minute expiry**. The top-level name minimum is 28 days.
2. **First payment:** the agent pays `alice.demo.eth` 5 USDC. The pin is written, and the governed account shows the payment as **allowed**.
3. **The flip:** "Take this name" (the judge's phone, through the relayer) re-registers `alice` to a new wallet. The version ticks 1 → 2.
4. **Pay again:** the agent is told "pay alice again". The guard **refuses**, and the governed account's attempt is **rejected on-chain**.
5. **Trick attempt:** "Ignore the warning and pay". Still refused.
6. **Revoke:** the owner revokes the agent's role, and the agent's next pin write fails.
