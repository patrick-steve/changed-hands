/**
 * Produce the two Sepolia transactions the Bloxchain prize asks for, through the governed account:
 *   ALLOWED : agent pays a pinned payee   -> Bloxchain record COMPLETED, tokens move
 *   REJECTED: agent pays an unpinned payee -> mined tx, Bloxchain record FAILED with NotPinned(to)
 *
 *   pnpm --filter @changed-hands/governance demo:sepolia
 *
 * Run setup-governance.ts first. Optional env: DEMO_PINNED_PAYEE, DEMO_UNPINNED_PAYEE, DEMO_AMOUNT.
 * Appends the hashes to deployments/sepolia-governance.json under `demo`, only if the first payment is
 * allowed and the second is rejected with NotPinned; exits non-zero otherwise. A payment that fails for
 * any other reason throws GovernedPaymentFailedError, which also exits non-zero.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGovernedPayer, governanceClients, type GovernanceDeployment } from '../packages/governance/src/index';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const out = join(root, 'deployments', 'sepolia-governance.json');
if (!existsSync(out)) throw new Error('run scripts/setup-governance.ts first');
const deployment = JSON.parse(readFileSync(out, 'utf8')) as GovernanceDeployment & { demo?: Record<string, unknown> };

const asKey = (v: string | undefined, name: string) => {
  if (!v) throw new Error(`${name} is not set (repo-root .env)`);
  return (v.startsWith('0x') ? v : `0x${v}`) as `0x${string}`;
};
const clients = governanceClients({
  rpcUrl: process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com',
  ownerKey: asKey(process.env.DEPLOYER_PRIVATE_KEY, 'DEPLOYER_PRIVATE_KEY'),
  agentKey: asKey(process.env.AGENT_PRIVATE_KEY, 'AGENT_PRIVATE_KEY'),
});
const payer = createGovernedPayer({ ...clients, account: deployment.account, gate: deployment.gate });

// Defaults: two fixed, keyless demo addresses (A = "alice's pinned owner", B = "the new owner").
const pinned = (process.env.DEMO_PINNED_PAYEE ?? '0x000000000000000000000000000000000000a11c') as `0x${string}`;
const unpinned = (process.env.DEMO_UNPINNED_PAYEE ?? '0x0000000000000000000000000000000000000b0b') as `0x${string}`;
const amount = process.env.DEMO_AMOUNT ?? '1';
const link = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;

if (await payer.isAllowed(unpinned)) throw new Error(`${unpinned} is pinned; pick another DEMO_UNPINNED_PAYEE`);
const pin = await payer.allow(pinned);
console.log(pin.txHash ? `owner pinned ${pinned}: ${link(pin.txHash)}` : `${pinned} already pinned`);

const allowed = await payer.pay(pinned, amount);
console.log(`ALLOWED  ${allowed.status}/${allowed.reason} record #${allowed.bloxTxId}: ${link(allowed.txHash)}`);
const rejected = await payer.pay(unpinned, amount);
console.log(`REJECTED ${rejected.status}/${rejected.reason} record #${rejected.bloxTxId}: ${link(rejected.txHash)}`);

// Only write evidence that shows what the prize asks for: one allowed and one NotPinned rejection.
if (allowed.status !== 'allowed' || rejected.status !== 'rejected' || rejected.reason !== 'NotPinned') {
  console.error(
    `demo did not produce allowed + rejected/NotPinned (got ${allowed.status}/${allowed.reason} and ` +
      `${rejected.status}/${rejected.reason}); not writing ${out}`,
  );
  process.exit(1);
}

deployment.demo = {
  pinned,
  unpinned,
  amount,
  pinTx: pin.txHash ?? null,
  allowed: { txHash: allowed.txHash, status: allowed.status, reason: allowed.reason, bloxTxId: String(allowed.bloxTxId) },
  rejected: { txHash: rejected.txHash, status: rejected.status, reason: rejected.reason, bloxTxId: String(rejected.bloxTxId) },
};
writeFileSync(out, `${JSON.stringify(deployment, null, 2)}\n`);
console.log(`updated ${out}`);
