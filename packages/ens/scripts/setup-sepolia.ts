// One-off, idempotent Sepolia setup for the Changed Hands demo parent.
//
//   pnpm -C packages/ens setup:sepolia
//
// Reads the repo-root .env (never committed):
//   DEPLOYER_PRIVATE_KEY  required; pays gas, owns the parent, holds every role
//   SEPOLIA_RPC_URL       default https://ethereum-sepolia-rpc.publicnode.com
//   DEMO_PARENT           label of the parent .eth, default changedhands-demo
//   RELAYER_ADDRESS       address that runs "Take this name", default the deployer
//   AGENT_ADDRESS         agent that writes pins; gets the changedhands.pins setter role
//
// Writes deployments/sepolia.json at the repo root (addresses + tx hashes, no
// secrets). Safe to rerun: finished steps print [skip].
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BaseError,
  createPublicClient,
  createWalletClient,
  formatEther,
  http,
  isAddress,
  keccak256,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { SEPOLIA } from '../src/addresses';
import { SETUP_MIN_BALANCE_WEI, setupDemoParent, type DemoDeployment } from '../src/setup';

async function main(): Promise<number> {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const envFile = path.join(repoRoot, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const key = process.env.DEPLOYER_PRIVATE_KEY?.trim();
  if (!key) {
    console.error('DEPLOYER_PRIVATE_KEY is not set (put it in the repo-root .env)');
    return 1;
  }
  const privateKey = (key.startsWith('0x') ? key : `0x${key}`) as Hex;
  const account = privateKeyToAccount(privateKey);
  const rpc = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
  const parentLabel = (process.env.DEMO_PARENT || 'changedhands-demo').replace(/\.eth$/, '').toLowerCase();
  const relayer = process.env.RELAYER_ADDRESS?.trim();
  if (relayer && !isAddress(relayer)) {
    console.error(`RELAYER_ADDRESS is not an address: ${relayer}`);
    return 1;
  }
  const agent = process.env.AGENT_ADDRESS?.trim() || undefined;
  if (agent && !isAddress(agent)) {
    console.error(`AGENT_ADDRESS is not an address: ${agent}`);
    return 1;
  }

  const out = path.join(repoRoot, 'deployments', 'sepolia.json');
  const stored: Partial<DemoDeployment> | undefined = existsSync(out)
    ? (JSON.parse(readFileSync(out, 'utf8')) as Partial<DemoDeployment>)
    : undefined;
  if (stored?.parent && stored.parent !== `${parentLabel}.eth`) {
    console.warn(`note: deployments/sepolia.json is for ${stored.parent}; setting up ${parentLabel}.eth instead`);
  }
  const previous = stored?.parent === `${parentLabel}.eth` ? stored : undefined;

  const transport = http(rpc, { retryCount: 5 });
  const publicClient = createPublicClient({ chain: sepolia, transport });
  const walletClient = createWalletClient({ chain: sepolia, transport, account });

  // A fresh run sends ~10 txs, ~3.5M gas in total (spike A5): 0.01 ETH covers that at a few gwei.
  const MIN_BALANCE = SETUP_MIN_BALANCE_WEI;
  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Sepolia ETH balance of ${account.address}: ${formatEther(balance)}`);
  if (balance < MIN_BALANCE && !previous?.txs?.register) {
    console.error(
      `Fund the deployer with Sepolia ETH first (have ${formatEther(balance)}, want at least ${formatEther(MIN_BALANCE)}).`,
    );
    return 1;
  }

  const sleep = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));
  let deployment: DemoDeployment;
  try {
    deployment = await setupDemoParent(
      { publicClient, walletClient, addresses: SEPOLIA },
      {
        parentLabel,
        relayer: relayer as Hex | undefined,
        agent: agent as Hex | undefined,
        // Commit secret derived from the key: private, and stable across reruns.
        secretSeed: keccak256(privateKey),
        // setupDemoParent re-checks chain time after each wait (Sepolia blocks are ~12 s).
        wait: sleep,
        log: (line) => console.log(line),
        previous,
      },
    );
  } catch (e) {
    // Finished steps are on-chain already; a rerun resumes from the failed one.
    console.error(`\nsetup failed: ${e instanceof BaseError ? e.shortMessage : String(e)}`);
    if (e instanceof BaseError && e.details) console.error(`details: ${e.details}`);
    console.error('Fix the cause and rerun; finished steps will be skipped.');
    return 1;
  }

  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(`\nwrote ${path.relative(repoRoot, out)}`);
  console.log(
    JSON.stringify(
      {
        parent: deployment.parent,
        userRegistry: deployment.userRegistry,
        permissionedResolver: deployment.permissionedResolver,
        relayer: deployment.relayer,
        agent: deployment.agent,
      },
      null,
      2,
    ),
  );
  return 0;
}

// exitCode (not process.exit) so open sockets close cleanly on Windows.
process.exitCode = await main();
