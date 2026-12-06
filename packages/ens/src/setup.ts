// Idempotent Sepolia setup for the demo parent (spike.md A3 + A5, PRD section 8).
// scripts/setup-sepolia.ts is the CLI around this; the fork test runs it as is.
//
// Steps, each skipped when already done:
//   1. mint MockUSDC to the deployer (public mint)
//   2. deploy the demo UserRegistry and the per-user PermissionedResolver
//      (VerifiableFactory proxies; addresses are predictable, so they go first)
//   3. commit → wait MIN_COMMITMENT_AGE → approve → register <parent>.eth, passing
//      the UserRegistry as subregistry and the resolver as resolver
//   4. make sure the parent points at both (setSubregistry / setResolver)
//   5. UserRegistry.setParent(ETHRegistry, label) (metadata / reverse only)
//   6. grant the relayer the registrar + unregister roles on the UserRegistry
//      (and setAddress on the resolver) unless it already holds them
//   7. if an agent is given, delegate it the changedhands.pins setter role
import { concat, keccak256, stringToBytes } from 'viem';
import {
  ethRegistrarAbi,
  mockErc20Abi,
  permissionedResolverAbi,
  registryReadAbi,
  registryWriteAbi,
} from './abis';
import type { EnsV2Addresses } from './addresses';
import type { Hex } from '@changed-hands/core';
import { deployPermissionedResolver, deployUserRegistry, saltFor } from './demo-registry';
import { PINS_KEY } from './pin-json';
import { grantPinRole, hasPinRole } from './pin-role';
import { REGISTRY_ROLES, RESOLVER_ROLES } from './roles';
import { RegistryStatus, labelId } from './state';
import { addressesOf, chainNow, write, type WriteDeps } from './tx';

/** Shape of deployments/sepolia.json. No secrets. */
export interface DemoDeployment {
  network: string;
  chainId: number;
  parent: string;
  owner: Hex;
  relayer: Hex;
  /** The agent allowed to write pins, and where they live (EnsPinStore options). */
  agent?: Hex;
  pins?: { recordName: string; key: string };
  userRegistry: Hex;
  permissionedResolver: Hex;
  parentExpiresAt: number;
  contracts: EnsV2Addresses;
  txs: Record<string, Hex>;
  updatedAt: string;
}

export interface SetupOptions {
  /** Label of the demo parent, e.g. "changedhands-demo" for changedhands-demo.eth. */
  parentLabel: string;
  /** Address that runs "Take this name". Defaults to the deployer. */
  relayer?: Hex;
  /** Agent to delegate the pins-key setter role to (skipped when absent). */
  agent?: Hex;
  /** Private seed for the commit secret (e.g. keccak256 of the deployer key), so a rerun reuses the commitment. */
  secretSeed: Hex;
  /** Registration length; defaults to the registrar's MIN_REGISTER_DURATION (28 days). */
  durationSec?: bigint;
  /** Wait `seconds` of chain time: a real sleep on Sepolia, a time warp on a fork. */
  wait: (seconds: number) => Promise<void>;
  log?: (line: string) => void;
  /** Previous deployments/sepolia.json, to keep tx hashes of steps skipped now. */
  previous?: Partial<DemoDeployment>;
  /** MockUSDC to mint when the deployer holds less than the price (6 dp). Default 100 USDC. */
  mintAmount?: bigint;
}

const REFERRER = `0x${'0'.repeat(64)}` as Hex;

/**
 * The deployer balance a fresh setup run needs: ~10 txs, ~3.5M gas in total
 * (spike A5) at a few gwei, with headroom. The one funding threshold: the
 * setup script checks against it and prints it.
 */
export const SETUP_MIN_BALANCE_WEI = 10n ** 16n; // 0.01 ETH

export async function setupDemoParent(deps: WriteDeps, opts: SetupOptions): Promise<DemoDeployment> {
  const log = opts.log ?? (() => {});
  const done = (step: string, tx?: Hex) => log(`[done] ${step}${tx ? `  tx ${tx}` : ''}`);
  const skip = (step: string) => log(`[skip] ${step}`);
  const { publicClient } = deps;
  const addresses = addressesOf(deps);
  const { ethRegistry, ethRegistrar, mockUsdc } = addresses;
  if (!mockUsdc) throw new Error('No MockUSDC on this chain');
  const me = deps.walletClient.account.address;
  const relayer = opts.relayer ?? me;
  const label = opts.parentLabel;
  const parent = `${label}.eth`;
  const txs: Record<string, Hex> = { ...(opts.previous?.txs ?? {}) };
  log(`deployer ${me}, relayer ${relayer}, parent ${parent}`);

  const parentState = () =>
    publicClient.readContract({ address: ethRegistry, abi: registryReadAbi, functionName: 'getState', args: [labelId(label)] });
  const initial = await parentState();
  const parentIsMine = initial.status === RegistryStatus.REGISTERED && initial.latestOwner.toLowerCase() === me.toLowerCase();
  if (initial.status === RegistryStatus.REGISTERED && !parentIsMine) {
    throw new Error(`${parent} is registered to ${initial.latestOwner}, not the deployer ${me}; pick another DEMO_PARENT`);
  }

  const duration =
    opts.durationSec ??
    (await publicClient.readContract({ address: ethRegistrar, abi: ethRegistrarAbi, functionName: 'MIN_REGISTER_DURATION' }));

  // 1. MockUSDC
  const [base, premium] = parentIsMine
    ? [0n, 0n]
    : await publicClient.readContract({
        address: ethRegistrar,
        abi: ethRegistrarAbi,
        functionName: 'getRegisterPrice',
        args: [label, duration, mockUsdc],
      });
  const price = base + premium;
  const balance = await publicClient.readContract({ address: mockUsdc, abi: mockErc20Abi, functionName: 'balanceOf', args: [me] });
  const mintAmount = opts.mintAmount ?? 100_000_000n;
  if (balance >= price && balance > 0n) {
    skip(`MockUSDC: deployer holds ${balance} (needs ${price})`);
  } else {
    txs.mintUsdc = await write(deps, {
      address: mockUsdc,
      abi: mockErc20Abi,
      functionName: 'mint',
      args: [me, mintAmount > price ? mintAmount : price],
    });
    done(`MockUSDC: minted ${mintAmount > price ? mintAmount : price} to the deployer`, txs.mintUsdc);
  }

  // 2. Proxies
  const reg = await deployUserRegistry(deps, { salt: saltFor(`${label}:user-registry`), admin: me });
  if (reg.deployed) txs.deployUserRegistry = reg.txHash!;
  (reg.deployed ? done : skip)(`UserRegistry at ${reg.address}`, reg.txHash);
  const res = await deployPermissionedResolver(deps, { salt: saltFor(`${label}:resolver`), admin: me });
  if (res.deployed) txs.deployPermissionedResolver = res.txHash!;
  (res.deployed ? done : skip)(`PermissionedResolver at ${res.address}`, res.txHash);

  // 3. Parent .eth via commit/reveal
  if (parentIsMine) {
    skip(`${parent} already registered to the deployer (expires ${new Date(Number(initial.expiry) * 1000).toISOString()})`);
  } else {
    const available = await publicClient.readContract({ address: ethRegistrar, abi: ethRegistrarAbi, functionName: 'isAvailable', args: [label] });
    if (!available) throw new Error(`${parent} is not available`);
    const secret = keccak256(concat([opts.secretSeed, keccak256(stringToBytes(`changed-hands:commit:${label}`))]));
    const commitment = await publicClient.readContract({
      address: ethRegistrar,
      abi: ethRegistrarAbi,
      functionName: 'makeCommitment',
      args: [label, me, secret, reg.address, res.address, duration, REFERRER],
    });
    const minAge = await publicClient.readContract({ address: ethRegistrar, abi: ethRegistrarAbi, functionName: 'MIN_COMMITMENT_AGE' });
    let committedAt = await publicClient.readContract({
      address: ethRegistrar,
      abi: ethRegistrarAbi,
      functionName: 'commitmentAt',
      args: [commitment],
    });
    if (committedAt > 0n && (await chainNow(publicClient)) < committedAt + 86_400n) {
      skip(`commitment ${commitment} already made at ${committedAt}`);
    } else {
      txs.commit = await write(deps, { address: ethRegistrar, abi: ethRegistrarAbi, functionName: 'commit', args: [commitment] });
      committedAt = await chainNow(publicClient);
      done(`commit ${commitment}`, txs.commit);
    }
    for (let now = await chainNow(publicClient); now <= committedAt + minAge; now = await chainNow(publicClient)) {
      const remaining = Number(committedAt + minAge - now) + 2;
      log(`waiting ${remaining}s for the commitment to mature (MIN_COMMITMENT_AGE ${minAge}s)`);
      await opts.wait(remaining);
    }
    const allowance = await publicClient.readContract({
      address: mockUsdc,
      abi: mockErc20Abi,
      functionName: 'allowance',
      args: [me, ethRegistrar],
    });
    if (allowance < price) {
      txs.approve = await write(deps, { address: mockUsdc, abi: mockErc20Abi, functionName: 'approve', args: [ethRegistrar, price] });
      done(`approve ${price} MockUSDC to the ETHRegistrar`, txs.approve);
    }
    txs.register = await write(deps, {
      address: ethRegistrar,
      abi: ethRegistrarAbi,
      functionName: 'register',
      args: [label, me, secret, reg.address, res.address, duration, mockUsdc, REFERRER],
    });
    done(`register ${parent} for ${duration}s, paying ${price} MockUSDC`, txs.register);
  }

  // 4. Parent → subregistry + resolver
  const state = await parentState();
  const sub = await publicClient.readContract({ address: ethRegistry, abi: registryReadAbi, functionName: 'getSubregistry', args: [label] });
  if (sub.toLowerCase() === reg.address.toLowerCase()) {
    skip(`${parent} subregistry is the UserRegistry`);
  } else {
    txs.setSubregistry = await write(deps, {
      address: ethRegistry,
      abi: registryWriteAbi,
      functionName: 'setSubregistry',
      args: [state.tokenId, reg.address],
    });
    done(`set ${parent} subregistry → ${reg.address}`, txs.setSubregistry);
  }
  const resolver = await publicClient.readContract({ address: ethRegistry, abi: registryReadAbi, functionName: 'getResolver', args: [label] });
  if (resolver.toLowerCase() === res.address.toLowerCase()) {
    skip(`${parent} resolver is the PermissionedResolver`);
  } else {
    txs.setResolver = await write(deps, {
      address: ethRegistry,
      abi: registryWriteAbi,
      functionName: 'setResolver',
      args: [state.tokenId, res.address],
    });
    done(`set ${parent} resolver → ${res.address}`, txs.setResolver);
  }

  // 5. Canonical parent link (not needed for resolution; spike A3 step 3)
  const [linkedParent, linkedLabel] = await publicClient.readContract({
    address: reg.address,
    abi: registryWriteAbi,
    functionName: 'getParent',
  });
  if (linkedParent.toLowerCase() === ethRegistry.toLowerCase() && linkedLabel === label) {
    skip('UserRegistry parent link');
  } else {
    txs.setParent = await write(deps, { address: reg.address, abi: registryWriteAbi, functionName: 'setParent', args: [ethRegistry, label] });
    done(`UserRegistry.setParent(ETHRegistry, "${label}")`, txs.setParent);
  }

  // 6. Relayer roles
  const relayerRoles = REGISTRY_ROLES.REGISTRAR | REGISTRY_ROLES.UNREGISTER;
  const hasRegistryRoles = await publicClient.readContract({
    address: reg.address,
    abi: registryWriteAbi,
    functionName: 'hasRootRoles',
    args: [relayerRoles, relayer],
  });
  if (hasRegistryRoles) {
    skip(`relayer ${relayer} already holds registrar + unregister on the UserRegistry`);
  } else {
    txs.grantRelayerRegistryRoles = await write(deps, {
      address: reg.address,
      abi: registryWriteAbi,
      functionName: 'grantRootRoles',
      args: [relayerRoles, relayer],
    });
    done(`grant relayer registrar + unregister roles`, txs.grantRelayerRegistryRoles);
  }
  const hasResolverRoles = await publicClient.readContract({
    address: res.address,
    abi: permissionedResolverAbi,
    functionName: 'hasRootRoles',
    args: [RESOLVER_ROLES.SET_ADDRESS, relayer],
  });
  if (hasResolverRoles) {
    skip(`relayer ${relayer} already holds setAddress on the resolver`);
  } else {
    txs.grantRelayerResolverRoles = await write(deps, {
      address: res.address,
      abi: permissionedResolverAbi,
      functionName: 'grantRootRoles',
      args: [RESOLVER_ROLES.SET_ADDRESS, relayer],
    });
    done(`grant relayer setAddress on the resolver`, txs.grantRelayerResolverRoles);
  }

  // 7. Agent's pins-key role (pins live in changedhands.pins under the parent)
  if (opts.agent) {
    if (await hasPinRole(publicClient, { resolver: res.address, agent: opts.agent })) {
      skip(`agent ${opts.agent} already holds the ${PINS_KEY} setter role`);
    } else {
      txs.grantAgentPinRole = (await grantPinRole(deps, { resolver: res.address, agent: opts.agent, recordName: parent })).txHash;
      done(`grant agent ${opts.agent} setText on "${PINS_KEY}" only`, txs.grantAgentPinRole);
    }
  }

  const final = await parentState();
  return {
    network: deps.walletClient.chain.name.toLowerCase(),
    chainId: deps.walletClient.chain.id,
    parent,
    owner: me,
    relayer,
    ...(opts.agent ? { agent: opts.agent, pins: { recordName: parent, key: PINS_KEY } } : {}),
    userRegistry: reg.address,
    permissionedResolver: res.address,
    parentExpiresAt: Number(final.expiry),
    contracts: addresses,
    txs,
    updatedAt: new Date().toISOString(),
  };
}

