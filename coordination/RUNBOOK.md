# Runbook

## Running the live demo
The demo serves the in-memory mock until `DEMO_MOCK=0`. Then every demo route runs on Sepolia (`apps/web/src/lib/api/live/`, see API.md "Live backend"). Until everything below is in place those routes answer 503 `{ error: "Live demo not configured" }` and the server log says what is missing.

**1. Keys and env** (repo-root `.env` for the scripts and `pnpm dev`; Vercel project env for the deployment; never commit either):

| Var | Required | What |
|---|---|---|
| `DEPLOYER_PRIVATE_KEY` | yes | The agent's human owner: owns the demo parent, the resolver and PayeeGate, relays session/take, signs overrides. Needs Sepolia ETH (~0.01 for setup, then gas for every session, take, approval and revoke) |
| `AGENT_PRIVATE_KEY` | yes | The agent: writes the pins record and broadcasts governed payments. Needs Sepolia ETH for gas |
| `SEPOLIA_RPC_URL` | no | Default `https://ethereum-sepolia-rpc.publicnode.com`; a keyed provider is steadier under judge traffic |
| `ANTHROPIC_API_KEY` | no | Without it the agent runs its rule-based fallback (`mode: "fallback"`); the guard decides either way |
| `AGENT_MODEL` | no | Default `claude-sonnet-5-5` |
| `DEMO_MOCK` | yes, `0` | Switches the demo routes to live |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` | on Vercel | Upstash Redis REST (Vercel's Upstash integration sets these). Shares mock sessions across serverless functions (required for the mock on Vercel) and the live override amount / take and pin-record links. `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` work too |

**2. On-chain setup** (both idempotent; rerun to resume or to re-mint MockUSDC after a `nuke()`):
```sh
# ENS: register the demo parent (.eth, 28 days), its UserRegistry + PermissionedResolver,
# relayer roles, and the agent's soter.pins setter role (default parent soter-demo.eth; DEMO_PARENT to change). AGENT_ADDRESS is required for the live demo.
AGENT_ADDRESS=<address of AGENT_PRIVATE_KEY> pnpm -C packages/ens setup:sepolia        # -> deployments/sepolia.json
# Bloxchain: governed BasicAccount + PayeeGate, agent role, MockUSDC funding.
pnpm --filter @changed-hands/governance setup:sepolia                                  # -> deployments/sepolia-governance.json
```
Leave `RELAYER_ADDRESS` unset (the relayer must be the deployer). The setup takes a few minutes (the .eth commit waits 60 s).

**3. Commit the two deployments files.** They hold addresses and tx hashes only (no secrets). The API imports them statically so Vercel bundles them; the committed `{}` placeholders mean "not configured". The backend checks both were set up for the two keys in env.

**4. Flip it on:** set `DEMO_MOCK=0` (Vercel env, then redeploy; or `DEMO_MOCK=0 pnpm --filter web dev`). Check: `POST /api/session` returns an `alice-xxxx.<parent>` name and no `x-demo-mock` header. Keep the governed account funded with MockUSDC; a payment that fails for lack of funds is a 502, never shown as a refusal.

**Notes:** revoke is global for the demo agent and is restored by the next session. Routes have `maxDuration = 120`; a first pay, an override and a take each take ~3 Sepolia blocks. Write routes are rate limited per IP and globally (429). Roll back instantly by unsetting `DEMO_MOCK`.
