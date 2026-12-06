/**
 * Builds the real LiveDeps for Sepolia from a LiveConfig: viem clients,
 * the ENS reader and pin store, the governed payer, ONE Guard, the agent
 * and the relayer ops.
 *
 * Route -> package wiring:
 *   session   ens demoRegistry.registerLabel + setAddr (deployer as relayer), ens hasPinRole/grantPinRole (owner)
 *   state     ens NameReader.read + EnsPinStore.get
 *   pay       core Guard.safePay -> ens reader/EnsPinStore (agent key) + governance payer (owner allow, agent pay)
 *   take      ens demoRegistry.take (unregister, register, addr record with one retry) for a fresh burner
 *   agent     agent createPaymentAgent({ guard }).run -> the same Guard
 *   override  core overrideMessage signed by the owner key -> Guard.safePay({ overrideBy })
 *   revoke    ens revokePinRole (owner)
 */
import { randomBytes, randomInt } from 'node:crypto';

import { createPaymentAgent } from '@changed-hands/agent';
import { Guard } from '@changed-hands/core';
import {
  DEFAULT_TTL_SEC,
  EnsPinStore,
  SEPOLIA,
  createNameReader,
  demoRegistry,
  grantPinRole,
  hasPinRole,
  revokePinRole,
} from '@changed-hands/ens';
import { createGovernedPayer } from '@changed-hands/governance';
import { createPublicClient, createWalletClient, http, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';

import { getSharedRedis } from '../kv';
import { checkMainnet, muteMainnet } from '../mainnet';
import type { Hex } from '../types';
import { fileUnderPaidName, isApiError, scopeReader, type LiveDeps } from './backend';
import type { LiveConfig } from './config';
import { createLiveMemo } from './memo';
import { PendingTxs, managedAccount, serializeWallet, type SerialWallet } from './sender';

/** Sepolia blocks are ~12 s; poll receipts every second so routes return soon after inclusion. */
export const POLLING_INTERVAL_MS = 1_000;

function randomLabel(): string {
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += randomInt(36).toString(36);
  return `alice-${suffix}`;
}

/** A fresh address nobody holds a key for: "Alice", and every burner that takes a name. */
function randomAddress(): Hex {
  return `0x${randomBytes(20).toString('hex')}`;
}

export function createSepoliaDeps(cfg: LiveConfig): LiveDeps {
  const transport = http(cfg.rpcUrl, { retryCount: 2 });
  const publicClient = createPublicClient({ chain: sepolia, transport, pollingInterval: POLLING_INTERVAL_MS }) as PublicClient;
  const pending = new PendingTxs();
  const onSent = (hash: Hex) => pending.sent(hash);

  // One serialised sender per key, shared by every package that signs with it.
  const ownerAccount = managedAccount(cfg.deployerKey);
  const wallet = (account: ReturnType<typeof managedAccount>): SerialWallet =>
    serializeWallet(
      createWalletClient({ account, chain: sepolia, transport, pollingInterval: POLLING_INTERVAL_MS }) as SerialWallet,
      onSent,
    );
  const ownerWallet = wallet(ownerAccount);
  const agentWallet = wallet(managedAccount(cfg.agentKey));

  const { parent, userRegistry, permissionedResolver, pins } = cfg.ens;
  // The demo parent's registry is known: skip the on-chain getSubregistry walk on every read.
  const reader = scopeReader(
    createNameReader({
      client: publicClient,
      addresses: SEPOLIA,
      registryFor: (p) => (p === parent ? userRegistry : undefined),
    }),
    parent,
  );
  const store = new EnsPinStore({
    publicClient,
    walletClient: agentWallet,
    resolver: permissionedResolver,
    recordName: pins.recordName,
    key: pins.key,
  });
  const payer = createGovernedPayer({
    publicClient,
    owner: ownerWallet,
    agent: agentWallet,
    account: cfg.governance.account,
    gate: cfg.governance.gate,
  });
  // ONE guard per server instance: its lock serialises every payment this instance makes.
  const guard = new Guard({
    reader,
    store,
    payer,
    attemptOnRefuse: true,
    overrideSigner: cfg.deployer,
    chainId: cfg.chainId,
  });

  const ownerDeps = { publicClient, walletClient: ownerWallet, addresses: SEPOLIA };
  const registry = demoRegistry({ ...ownerDeps, registry: userRegistry, parent, resolver: permissionedResolver });
  const role = { resolver: permissionedResolver, agent: cfg.agent, recordName: pins.recordName, key: pins.key };

  /**
   * A fresh session's registration and its addr record are independent txs, so
   * they are sent back to back and mine together (~1 block, not 2). Either order
   * is safe: until both land the guard sees "unregistered" or "no address" and
   * refuses, and a failure of either surfaces as an error (502), never a session.
   */
  async function registerResolving(label: string, to: Hex): Promise<{ txHash: Hex }> {
    const [reg] = await Promise.all([
      registry.registerLabel(label, to, { ttlSec: DEFAULT_TTL_SEC }),
      registry.setAddr(label, to),
    ]);
    return { txHash: reg.txHashes[0]! };
  }

  return {
    guard,
    reader,
    store,
    agent: createPaymentAgent({ guard: fileUnderPaidName(guard, pending), rethrow: isApiError }),
    parent,
    chainId: cfg.chainId,
    owner: cfg.deployer,
    ttlSec: DEFAULT_TTL_SEC,
    signAsOwner: (message) => ownerAccount.signMessage!({ message }),
    register: registerResolving,
    /**
     * ens demoRegistry.take: unregister (the version ticks), register to the
     * burner, then point its addr at the burner, retrying the addr once and
     * throwing PartialTakeError if it still fails. Three blocks, sequential.
     */
    async take(label, to) {
      const r = await registry.take(label, to, { ttlSec: DEFAULT_TTL_SEC });
      // txHashes = [unregister?, register, setAddr]: the registration is the one before the addr record.
      return { txHash: r.txHashes[r.txHashes.length - 2]! };
    },
    pinRole: {
      held: () => hasPinRole(publicClient, role),
      grant: () => grantPinRole(ownerDeps, role),
      revoke: () => revokePinRole(ownerDeps, role),
    },
    pending,
    // Override amount and take/pin-record tx links, shared across serverless instances via Redis when configured.
    memo: createLiveMemo(getSharedRedis()),
    randomAddress,
    randomLabel,
    clock: () => Math.floor(Date.now() / 1000),
    check: checkMainnet,
    mute: muteMainnet,
  };
}
