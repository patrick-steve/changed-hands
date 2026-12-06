# ENS integration (Best Integration of AI Agents with ENSv2)

## The one line for ENS
**A raw address can't tell you it changed hands. An ENSv2 name can. Soter is the first agent that listens.**

Without ENS there's nothing to check, so ENS isn't decoration here: it *is* the product. The pitch is "ENSv2 made payments to names safer than payments to addresses, and here's the proof", never "ENS has a hole".

## What the prize asks for, and what we deliver

| ENS prize text / judging focus | Soter |
|---|---|
| ENS must **clearly improve identity or discoverability**, not cosmetically | ENS becomes a **continuity signal**: the agent pays a name only while it's still the same party. Delete ENS and the product disappears. |
| "A name others can **find, verify, and pay**" | That's literally our job: making *verify-then-pay* safe across ownership changes. |
| **Enhanced Access Control:** delegate the right to edit specific records | The user grants the agent a scoped role to write one text record, `soter.pins`, and revokes it with one transaction (after that the agent cannot pin new payees, and fails closed). This is the "authority you can revoke" pattern that won the last two ENSv2 tracks (Relay 1st, Batas 2nd). |
| ENSv2-native, not v1 patterns | We read the **ENSv2 version counter** (the low 32 bits of the registry resource, with every ancestor checked for subnames), which bumps on re-registration. It's v2-only, and we're its first consumer. Pinning the token ID instead would false-alarm, because the token regenerates on role changes. |
| Names registered on Sepolia/mainnet, **resolving, no hard-coded values** | `soter-demo.eth` + `alice.soter-demo.eth` (Sepolia), and a live mainnet `mute.eth` panel fetched on load |
| **Live demo link** required | The hosted page runs the whole loop with no wallet (relayer): pay, take the name, refused, check any name |
| Bonus: mainnet | The lookup reads **mainnet** live and works for any `.eth` name. (A 24/7 watcher is roadmap, not built.) |

## ENSv2 features used
1. **The EAC version counter** (`PermissionedRegistry._register` increments `eacVersionId` when the name is re-registered): our "changed hands" signal.
2. **Enhanced Access Control roles:** the agent's delegated, revocable write access for pins.
3. **UserRegistry subregistries:** short-expiry subnames for the live flip.
4. **The Universal Resolver:** resolves both v2 names and unmigrated v1 names (through ENSV1Resolver).
5. **ENSIP-31 payment preferences (where present):** the guard checks continuity *before* honouring a name's payment preferences.

## What ENS gets out of it
- **A payer-side complement to [contracts-v2 #489](https://github.com/ensdomains/contracts-v2/issues/489)**, an open issue that lists "dropcatching, lookalike addresses, misdirected transfers" as pains of name expiry and proposes an owner-side renewal fix.
- **Proof that ENSv2's design pays off:** the version counter turns a long-standing weakness of paying by name into a guarantee no raw address can offer.
- **A reason for agents to prefer names over addresses:** names now come with a continuity guarantee.
- **A public good (roadmap):** a verdict feed any wallet can query, plus a one-page `payee-continuity` record proposal to go alongside ENSIP-31. The live mainnet lookup exists today.

## Questions ENS judges will ask (short answers)
- **"v2 already stops expired names resolving."**
  - True during the 28-day grace, and that's good.
  - But around day 50 the name resolves again, silently, to whoever bought it. An agent retrying a payment pays them.
  - And unmigrated v1 names keep resolving after expiry: mute.eth's v1 registration expired on 16 Aug 2026 and it was re-registered by a new owner on 5 Dec 2026.
- **"Why not pin the token ID?"** It regenerates on every role grant or revoke. The EAC version changes only on re-registration.
- **"Why not pin the address?"** Owners must be able to rotate wallets. We pin the *ownership*, not the address.
- **"Legitimate transfer?"** The version stays the same, so it's a soft warning plus re-pin. Re-registration after expiry bumps the version, so it's refused.
- **"Parent name changes hands?"** The guard walks up the labels and checks every parent's version.
- **"ENSIP?"** A one-page `payee-continuity` note is planned (roadmap).
