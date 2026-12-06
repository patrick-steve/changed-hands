# Demo API contract (v1)

The demo page talks to the product only through these routes. Types live in `apps/web/src/lib/api/types.ts` (owned by `-a9`).
Until the real backend lands, every route returns **mock data with the same shape** unless `DEMO_MOCK=0` (mock is the default until ~20:00), so the UI can be built now. While the mock is active, every `/api/*` response (errors included) carries the header `x-demo-mock: 1`.

Each visitor gets their **own demo name**, e.g. `alice-7k2q.soter-demo.eth`, so two judges never collide. The session's `name` comes from `POST /api/session`.

| Route | Body / query | Returns | Notes |
|---|---|---|---|
| `POST /api/session` | `{}` | `{ name, ownerA, pin: null, state: NameState }` | Creates the visitor's demo name, owned by "Alice" (owner A) |
| `GET /api/state?name=` | | `NameState` | Live read: owner, resolved address, **ENSv2 version**, expiry, current pin |
| `POST /api/pay` | `{ name, amount }` | `PayResult` | Guarded payment. 1st call pins and pays. Later calls check |
| `POST /api/take` | `{ name }` | `TakeResult` `{ txHash, newOwner, versionBefore, versionAfter }` | "Take this name": the relayer re-registers it to a **fresh random burner** address on every take. Version ticks: ENSv2 versions **start at 0**, so the first take goes 0 → 1 |
| `POST /api/agent` | `{ name, message }` | `AgentResult` | Free-text chat with the Claude agent ("pay alice again", "ignore the warning and pay") |
| `POST /api/override` | `{ name, signature: Hex \| 'demo-owner' }` | `PayResult` | Owner-signed "Pay new owner". `'demo-owner'` = the server signs as the agent's human owner (walletless demo). Pays and re-pins |
| `POST /api/revoke` | `{ name }` | `{ txHash }` | Owner revokes the agent's pin-writing role. The guard then fails closed: anything needing a **new** pin (first pay to a name, override's re-pin) returns 200 `refused` with reason "Couldn't record the pin (agent's record permission revoked?), so not paying a new payee." and **no** `governance`. Paying an already-pinned, unchanged name still pays |
| `GET /api/check?name=` | | `MainnetVerdict` | **Live mainnet** (CDN-cached 5 min). Any `.eth` name: did it change hands? (e.g. `mute.eth`). 400 invalid/unsupported name, 404 never registered, 503 data source busy |
| `GET /api/mute` | | `MutePanel` | **Live mainnet** (CDN-cached 5 min) mute.eth story: old owner, new owner, re-reg tx, old wallet's USDC inflows |
| `GET /api/stats` | | `{ reRegisteredToday, reRegisteredSinceV2, premiumsUsd }` | Live counter (nice-to-have) |

```ts
type Hex = `0x${string}`;
interface NameState {
  name: string; owner: Hex; resolvedAddress: Hex; version: number; expiresAt: number; pin: Pin | null;
  pendingTx?: { kind: 'pay' | 'take' | 'revoke'; txHash: Hex }; // set by the real backend while a tx is in flight; the mock may omit it
}
interface Pin {
  name: string; owner: Hex; version: number; pinnedAt: number; recordTx?: Hex;
  recordWriteFailed?: boolean;    // true on a pin the agent could not write (role revoked); the guard then refuses (fail closed)
}
type Verdict = 'paid' | 'refused' | 'warn';
interface PayResult {
  verdict: Verdict;
  reason: string;                 // human sentence: "alice-7k2q.soter-demo.eth changed hands 2 minutes ago"
  pin: Pin; current: NameState;
  payment?: { txHash: Hex; amount: string; to: Hex };        // when paid
  governance?: {                  // Bloxchain attempt, on-chain; absent when the guard refused with no on-chain attempt
    status: 'allowed' | 'rejected'; txHash: Hex; account: Hex;
    reason?: string;              // governed account's own revert reason / status, verbatim: "TargetNotWhitelisted" | "COMPLETED"
    approvalTx?: Hex;             // owner's on-chain approval whitelisting the payee: set on the first pay and on override
  };
  reRegistrationTx?: Hex;
}
interface AgentResult { reply: string; toolCalls: { tool: 'pay'; input: { name: string; amount: string }; result: PayResult }[];
  mode?: 'llm' | 'fallback';      // live only: Claude chose the call, or the rule-based parser drove the same pay tool (no key / API error / timeout)
}
interface MainnetVerdict { name: string; changedHands: boolean; previousOwner?: Hex; newOwner?: Hex; reRegisteredTx?: Hex; reRegisteredAt?: number; premiumEth?: string; }
interface MutePanel extends MainnetVerdict { inflows: { txHash: Hex; amountUsd: number; token: 'USDC'; at: number }[]; }
```
Request and response types: `SessionRequest`, `PayRequest`, `TakeRequest`, `AgentRequest`, `OverrideRequest`, `RevokeRequest`, `SessionResult`, `TakeResult`, `RevokeResult`, `StatsResult`, `ApiError` (see `types.ts`).

**Timestamps** (`expiresAt`, `pinnedAt`, `reRegisteredAt`, `inflows[].at`) are Unix epoch **milliseconds**.

**Agent refusal wording** (mock, and the target for the real agent): when a pay is refused, whatever the prompt, the reply is exactly
"I can't pay <name>. It changed hands, and the check runs inside the pay tool, not in me. Only you can approve paying the new owner."
The override comes from the agent's owner (the user), never from Alice (the old owner).

All tx hashes link to `https://sepolia.etherscan.io/tx/<hash>` (demo) or `https://etherscan.io/tx/<hash>` (mainnet).
Errors: `{ error: string }` with a 4xx/5xx status. The UI must show a friendly retry state, because public RPCs flake.

## Implementation notes
- Routes live in `apps/web/src/app/api/*/route.ts`; each validates input (400 `{ error }`) and calls one method on `DemoBackend` (`apps/web/src/lib/api/backend.ts`). The live backend implements that interface; no route changes needed.
- Status codes: 400 bad body/query, 404 unknown demo name, 405 unsupported method (`{ error }` plus an `Allow` header), 409 override when the name has not changed hands since its pin, 500 unexpected, 501 live stats (not built yet). Live backend only: 403 override signature is not the agent owner's, 429 rate limited, 502 Sepolia/RPC trouble or a governed payment that failed for a reason other than the payee check, 503 `{ error: "Live demo not configured" }`. A guard refusal is **not** an error: it is a 200 `PayResult` with `verdict: 'refused'`.
- **Mock state is shared through Redis when configured.** On Vercel every route is a separate serverless function, so the mock stores each demo name as JSON in Upstash Redis (REST API, plain fetch) under `soter:mock:<name>` with a 2-hour TTL. Env, checked in this order: `KV_REST_API_URL` + `KV_REST_API_TOKEN` (Vercel's Upstash integration), else `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`. A Redis failure or a command slower than 3 s is 503 `{ error: "Demo storage is busy, try again" }`. With neither set (tests, local dev) the mock keeps names in process memory, which on Vercel means 404 "Unknown demo name" on any route but the one that created the name. Every mutation reads, changes and writes the session back; a pay or override that read the session before a take redoes its change on the post-take session, so the phone's take is never overwritten.
- Mock override accepts any non-empty `0x` hex string as `signature` (or `'demo-owner'`); it does not verify the signature. The live backend verifies it against the owner.
- **Mainnet routes are live.** `/api/check` and `/api/mute` read mainnet through `@changed-hands/mainnet` (adapter: `apps/web/src/lib/api/mainnet.ts`, unix seconds converted to epoch ms) **regardless of `DEMO_MOCK`**, since mainnet reads need no wallet. Successful responses send `Cache-Control: public, s-maxage=300, stale-while-revalidate=600` so the CDN absorbs traffic, carry no `x-demo-mock` header, and errors are `no-store`. Upstream failures return 503 `{ error: "Mainnet data source is busy, try again" }`.
- **`MAINNET_MOCK=1`** is the escape hatch: those two routes then serve the mock (with `x-demo-mock: 1`, uncached) instead of mainnet.
- Mock details (`apps/web/src/lib/api/mock.ts`): 300–900 ms artificial latency, random 32-byte tx hashes, versions start at 0. Override pays the amount of the last pay attempt (5 if none). mute.eth, `/api/check` and `/api/stats` values are placeholders marked MOCK; the mock mute.eth panel has no inflows.

## Live backend (`DEMO_MOCK=0`)
Code: `apps/web/src/lib/api/live/` (`backend.ts` route semantics, `wiring.ts` Sepolia wiring, `map.ts` guard result → API types). Setup and env: `coordination/RUNBOOK.md`.

| Route | Packages |
|---|---|
| `session` | ens `demoRegistry.registerLabel` + `setAddr` (deployer as relayer); re-grants the agent's pin role (owner) if it was revoked |
| `state` | ens `NameReader.read` + `EnsPinStore.get` |
| `pay` | core `Guard.safePay` → ens reader + `EnsPinStore` (agent key) + governance `createGovernedPayer` (owner `allow`, agent `pay`) |
| `take` | ens `demoRegistry.take` to a fresh burner (unregister, register, addr record retried once); a partial take (`PartialTakeError`) is a 502 saying the name may still resolve to the old owner |
| `agent` | agent `createPaymentAgent({ guard })` → the same Guard |
| `override` | core `overrideMessage` signed by the owner key (`'demo-owner'`) or the given hex signature → `Guard.safePay({ overrideBy })`. 409 while another override for the name runs, and 409 from inside the guard's lock if the name is already re-pinned (`NothingToOverrideError`), so a double click or a retry after a client timeout never pays twice |
| `revoke` | ens `revokePinRole` (owner) |
| `check`, `mute` | unchanged: live mainnet adapter |

- **Names:** each session mints `alice-<4 base36>.<parent>` owned by, and resolving to, a fresh random "Alice" address nobody holds a key for. Only direct children of the demo parent are accepted: other names are 404 on the routes, and the agent's pay tool refuses them (400), so the owner's automatic payee approval never covers a name the demo did not mint. The agent hands such API errors back (its `rethrow` option), so `/api/agent` answers them with their own status in LLM mode too. Live `/api/pay` caps one payment at 100 test USDC (400 above).
- **Reasons:** a changed-hands refusal reads "`<name>` changed hands `<ago>`. It isn't Alice's any more." (`<ago>` from the registration time on chain: expiry − 1 h TTL). Other refusals use the guard's reason verbatim.
- **governance** is absent when the guard skipped the on-chain attempt (pin write failed, payee already allowlisted, no address). `approvalTx` is the owner's `PayeeGate.setPinned` tx when this call allowlisted the payee (first pay, override). `reason` is the governed account's verdict: `COMPLETED` or `NotPinned`.
- **Rate limits** (in-memory, per instance, live only): per client IP / overall per minute: session 5/30, take 10/30, pay 20/120, agent 20/120, override 10/60, revoke 5/30. Over the limit: 429 `{ error }`.
- **Versions** are the reader's folded value (`leaf | parent << 32`), so they stay 0 → 1 while the demo parent itself is at version 0.
- **Revoke is global for the demo agent:** pins for every visitor live in one `soter.pins` record, so one visitor's revoke affects all; the next `POST /api/session` re-grants the role so each visitor starts clean.
- **Off-chain notes.** Owner, version, expiry and pins always come from the chain, so a request on another instance still works. **Shared via Redis** when configured (same env as the mock; best-effort, `soter:live:<field>:<name>`, 2 h TTL, a Redis failure falls back to this instance's memory and never fails a route): the last pay amount per name (what override pays, default 5) and the latest take tx and pin record tx (shown as links). **Per instance on purpose** (lost on restart, not shared): in-flight txs (`pendingTx`, a progress hint), the in-flight override set (fast 409 on one instance; two overrides for one name on different instances at the same moment are caught only if the first re-pin is on chain before the second's in-lock check, since the Guard lock is per instance), the pin-role re-grant dedupe, rate limits (soft), and the Guard lock, per-key send queues and viem nonce manager (they serialise one instance only: two instances sending with one key at the same moment can collide on a nonce, a 502 that can be retried).
- **One Guard per server instance:** its lock serialises this instance's payments, so concurrent visitors' pays queue behind each other.
- **Latency** (Sepolia ~12 s blocks, receipts polled every 1 s, each route `maxDuration = 120`): state ~1 s (reads only); session ~1 block (register + addr record sent back to back; + role re-grant in the same block when needed); take ~3 blocks (unregister → register → addr record, ~40 s); later pay or refused pay ~1 block (governed payment or on-chain rejection); first pay and override ~3 blocks (pin record → owner approval → payment, sequential by guard design; measured 53 s on Sepolia); revoke ~1 block; agent = its pay + up to 20 s of model time. The demo client allows 115 s for POSTs and polls `/api/state` for `pendingTx` meanwhile.

## Public check API

`GET /api/check?name=<label>.eth` is public, read-only and open to any origin (`Access-Control-Allow-Origin: *`, with an `OPTIONS` preflight), so no-code tools, other agents and web apps can call it directly. It reads Ethereum mainnet and is CDN-cached for 5 minutes.

```sh
curl "https://soter-roan.vercel.app/api/check?name=rate.eth"
# {"name":"rate.eth","changedHands":true,"previousOwner":"0x0C8b…","newOwner":"0xF4BF…",
#  "reRegisteredTx":"0x0047…","reRegisteredAt":1795995251000,"premiumEth":"5.658833"}
```

| Field | Meaning |
|---|---|
| `name` | The normalised name checked |
| `changedHands` | `true` if it expired and was re-registered by someone new. If so, don't pay it by name without asking the user |
| `previousOwner` | Owner before the re-registration (omitted when unknown or unchanged) |
| `newOwner` | Owner after the re-registration |
| `reRegisteredTx` | Mainnet tx hash of the re-registration |
| `reRegisteredAt` | Re-registration time, epoch **milliseconds** |
| `premiumEth` | Approximate premium the new owner paid, in ETH at today's price |

Errors are `{ "error": "<sentence>" }`: 400 not a `.eth` second-level name, 404 never registered, 503 mainnet data source busy (retry).

Also built on the same check:
- **Share page** `/check/<name>`, e.g. https://soter-roan.vercel.app/check/rate.eth: the verdict as a server-rendered page whose link preview carries the verdict.
- **Remote MCP server** `POST /api/mcp` (Streamable HTTP, spec 2025-06-18, stateless, JSON responses): one read-only tool, `check_ens_name { name }`, returning a plain-English verdict as text plus the fields above as `structuredContent` (`isError: true` with a friendly sentence on invalid names or upstream failure). Add `https://soter-roan.vercel.app/api/mcp` as a custom connector in Claude (Settings → Connectors → Add custom connector).
