/**
 * One-off Sepolia setup for the Bloxchain governed account (PRD PR 7). Idempotent: every step reads
 * chain state first and skips what is done, so re-run it freely (e.g. to re-fund after MockUSDC nuke()).
 *
 *   pnpm --filter @changed-hands/governance setup:sepolia
 *
 * Reads the repo-root .env: DEPLOYER_PRIVATE_KEY (owner), AGENT_PRIVATE_KEY (agent), SEPOLIA_RPC_URL.
 * Writes deployments/sepolia-governance.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { governanceClients, setupGovernance, type GovernanceDeployment } from '../packages/governance/src/index';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const need = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (repo-root .env)`);
  return v;
};
const asKey = (v: string) => (v.startsWith('0x') ? v : `0x${v}`) as `0x${string}`;

const out = join(root, 'deployments', 'sepolia-governance.json');
const existing: Partial<GovernanceDeployment> | undefined = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : undefined;

const clients = governanceClients({
  rpcUrl: process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com',
  ownerKey: asKey(need('DEPLOYER_PRIVATE_KEY')),
  agentKey: asKey(need('AGENT_PRIVATE_KEY')),
});

console.log(`owner ${clients.owner.account.address}`);
console.log(`agent ${clients.agent.account.address}`);
for (const [who, w] of [['owner', clients.owner], ['agent', clients.agent]] as const) {
  const bal = await clients.publicClient.getBalance({ address: w.account.address });
  console.log(`${who} balance ${Number(bal) / 1e18} ETH`);
}

const deployment = await setupGovernance({ ...clients, existing, log: (m) => console.log(m) });

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(deployment, null, 2)}\n`);
console.log(`wrote ${out}`);
console.log(`account https://sepolia.etherscan.io/address/${deployment.account}`);
console.log(`gate    https://sepolia.etherscan.io/address/${deployment.gate}`);
