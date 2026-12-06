// One-off, idempotent Sepolia setup for the Changed Hands demo parent.
//
//   pnpm -C packages/ens setup:sepolia
//
// Reads the repo-root .env (never committed):
//   DEPLOYER_PRIVATE_KEY  required; pays gas, owns the parent, holds every role
//   SEPOLIA_RPC_URL       default https://ethereum-sepolia-rpc.publicnode.com
//   DEMO_PARENT           label of the parent .eth, default changedhands-demo
//   RELAYER_ADDRESS       address that runs "Take this name", default the deployer
//
// Writes deployments/sepolia.json at the repo root (addresses + tx hashes, no
// secrets). Safe to rerun: finished steps print [skip].
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, isAddress, keccak256, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { SEPOLIA } from '../src/addresses';
import { setupDemoParent, type DemoDeployment } from '../src/setup';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const envFile = path.join(repoRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const key = process.env.DEPLOYER_PRIVATE_KEY?.trim();
if (!key) {
  console.error('DEPLOYER_PRIVATE_KEY is not set (put it in the repo-root .env)');
  process.exit(1);
}
const privateKey = (key.startsWith('0x') ? key : `0x${key}`) as Hex;
const account = privateKeyToAccount(privateKey);
const rpc = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
const parentLabel = (process.env.DEMO_PARENT || 'changedhands-demo').replace(/\.eth$/, '').toLowerCase();
const relayer = process.env.RELAYER_ADDRESS?.trim();
if (relayer && !isAddress(relayer)) {
  console.error(`RELAYER_ADDRESS is not an address: ${relayer}`);
  process.exit(1);
}

const out = path.join(repoRoot, 'deployments', 'sepolia.json');
const previous: Partial<DemoDeployment> | undefined = existsSync(out)
  ? (JSON.parse(readFileSync(out, 'utf8')) as Partial<DemoDeployment>)
  : undefined;
if (previous?.parent && previous.parent !== `${parentLabel}.eth`) {
  console.warn(`note: deployments/sepolia.json is for ${previous.parent}; setting up ${parentLabel}.eth instead`);
}

const transport = http(rpc, { retryCount: 5 });
const publicClient = createPublicClient({ chain: sepolia, transport });
const walletClient = createWalletClient({ chain: sepolia, transport, account });

const balance = await publicClient.getBalance({ address: account.address });
console.log(`Sepolia ETH balance of ${account.address}: ${Number(balance) / 1e18}`);
if (balance === 0n) {
  console.error('The deployer has no Sepolia ETH; fund it first (about 0.01 ETH is plenty).');
  process.exit(1);
}

const sleep = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));
const deployment = await setupDemoParent(
  { publicClient, walletClient, addresses: SEPOLIA },
  {
    parentLabel,
    relayer: relayer as Hex | undefined,
    // Commit secret derived from the key: private, and stable across reruns.
    secretSeed: keccak256(privateKey),
    // setupDemoParent re-checks chain time after each wait (Sepolia blocks are ~12 s).
    wait: sleep,
    log: (line) => console.log(line),
    previous: previous?.parent === `${parentLabel}.eth` ? previous : undefined,
  },
);

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(deployment, null, 2)}\n`);
console.log(`\nwrote ${path.relative(repoRoot, out)}`);
console.log(JSON.stringify({ parent: deployment.parent, userRegistry: deployment.userRegistry, permissionedResolver: deployment.permissionedResolver, relayer: deployment.relayer }, null, 2));
