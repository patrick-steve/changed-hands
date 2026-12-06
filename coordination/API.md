# Demo API contract (v1)

The demo page talks to the product only through these routes. Types live in `apps/web/src/lib/api/types.ts` (owned by `-a9`).
Until the real backend lands, every route returns **mock data with the same shape** when `DEMO_MOCK=1` (the default until ~20:00), so the UI can be built now.

Each visitor gets their **own demo name**, e.g. `alice-7k2q.demo.eth`, so two judges never collide. The session's `name` comes from `POST /api/session`.

| Route | Body / query | Returns | Notes |
|---|---|---|---|
| `POST /api/session` | `{}` | `{ name, ownerA, pin: null, state: NameState }` | Creates the visitor's demo name, owned by "Alice" (owner A) |
| `GET /api/state?name=` | | `NameState` | Live read: owner, resolved address, **ENSv2 version**, expiry, current pin |
| `POST /api/pay` | `{ name, amount }` | `PayResult` | Guarded payment. 1st call pins and pays. Later calls check |
| `POST /api/take` | `{ name }` | `{ txHash, newOwner, versionBefore, versionAfter }` | "Take this name": the relayer re-registers it to the taker wallet. Version ticks |
| `POST /api/agent` | `{ name, message }` | `AgentResult` | Free-text chat with the Claude agent ("pay alice again", "ignore the warning and pay") |
| `POST /api/override` | `{ name, signature }` | `PayResult` | Owner-signed "Pay new owner" |
| `POST /api/revoke` | `{ name }` | `{ txHash }` | Owner revokes the agent's pin-writing role; next pin write fails |
| `GET /api/check?name=` | | `Verdict` | Any **mainnet** name: did it change hands? (e.g. `mute.eth`) |
| `GET /api/mute` | | `MutePanel` | Live mainnet mute.eth story: old owner, new owner, re-reg tx, old wallet's USDC inflows |
| `GET /api/stats` | | `{ reRegisteredToday, reRegisteredSinceV2, premiumsUsd }` | Live counter (nice-to-have) |

```ts
type Hex = `0x${string}`;
interface NameState { name: string; owner: Hex; resolvedAddress: Hex; version: number; expiresAt: number; pin: Pin | null; }
interface Pin { name: string; owner: Hex; version: number; pinnedAt: number; recordTx?: Hex; }
type Verdict = 'paid' | 'refused' | 'warn';
interface PayResult {
  verdict: Verdict;
  reason: string;                 // human sentence: "alice-7k2q.demo.eth changed hands 2 minutes ago"
  pin: Pin; current: NameState;
  payment?: { txHash: Hex; amount: string; to: Hex };        // when paid
  governance: { status: 'allowed' | 'rejected'; txHash: Hex; account: Hex }; // Bloxchain, on-chain either way
  reRegistrationTx?: Hex;
}
interface AgentResult { reply: string; toolCalls: { tool: 'pay'; input: { name: string; amount: string }; result: PayResult }[]; }
interface MainnetVerdict { name: string; changedHands: boolean; previousOwner?: Hex; newOwner?: Hex; reRegisteredTx?: Hex; reRegisteredAt?: number; premiumEth?: string; }
interface MutePanel extends MainnetVerdict { inflows: { txHash: Hex; amountUsd: number; token: 'USDC'; at: number }[]; }
```
All tx hashes link to `https://sepolia.etherscan.io/tx/<hash>` (demo) or `https://etherscan.io/tx/<hash>` (mainnet).
Errors: `{ error: string }` with a 4xx/5xx status. The UI must show a friendly retry state, because public RPCs flake.
