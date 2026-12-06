/**
 * Live demo configuration: secrets from env, addresses from the two
 * deployments files the setup scripts write at the repo root.
 *
 * The JSON files are imported statically so Vercel bundles them with the
 * routes (no filesystem reads at runtime). They are committed as `{}`
 * placeholders until the wallet is funded and the setup scripts run.
 *
 * Anything missing or inconsistent throws `LiveNotConfiguredError`; the
 * backend turns it into 503 `{ error: "Live demo not configured" }`. The
 * detailed reason is only logged server-side and never names a key value.
 */
import { privateKeyToAccount } from 'viem/accounts';

import ensDeploymentJson from '../../../../../../deployments/sepolia.json';
import governanceDeploymentJson from '../../../../../../deployments/sepolia-governance.json';
import type { Hex } from '../types';

export const SEPOLIA_CHAIN_ID = 11155111;
export const DEFAULT_SEPOLIA_RPC_URL = 'https://ethereum-sepolia-rpc.publicnode.com';
export const LIVE_NOT_CONFIGURED = 'Live demo not configured';

export class LiveNotConfiguredError extends Error {
  constructor(readonly detail: string) {
    super(`${LIVE_NOT_CONFIGURED}: ${detail}`);
    this.name = 'LiveNotConfiguredError';
  }
}

export interface LiveConfig {
  rpcUrl: string;
  chainId: number;
  /** The agent's human owner: override signer, ENS/PayeeGate owner, relayer. */
  deployerKey: Hex;
  deployer: Hex;
  /** The agent: writes pins, broadcasts governed payments. */
  agentKey: Hex;
  agent: Hex;
  ens: {
    /** Demo parent, e.g. changedhands-demo.eth. Visitor names live under it. */
    parent: string;
    userRegistry: Hex;
    permissionedResolver: Hex;
    /** Name the pins text record lives under, and its key. */
    pins: { recordName: string; key: string };
  };
  governance: { account: Hex; gate: Hex; token: Hex };
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const KEY = /^(0x)?[0-9a-fA-F]{64}$/;

type Env = Record<string, string | undefined>;

function fail(detail: string): never {
  throw new LiveNotConfiguredError(detail);
}

function obj(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${what} is not an object`);
  return value as Record<string, unknown>;
}

function address(o: Record<string, unknown>, field: string, what: string): Hex {
  const v = o[field];
  if (typeof v !== 'string' || !ADDRESS.test(v)) fail(`${what}.${field} is missing or not an address`);
  return v.toLowerCase() as Hex;
}

function str(o: Record<string, unknown>, field: string, what: string): string {
  const v = o[field];
  if (typeof v !== 'string' || v.trim() === '') fail(`${what}.${field} is missing`);
  return v.trim();
}

function privateKey(env: Env, name: string): Hex {
  const raw = env[name]?.trim();
  if (!raw) fail(`${name} is not set`);
  if (!KEY.test(raw)) fail(`${name} is not a 32-byte hex private key`);
  return (raw.startsWith('0x') ? raw : `0x${raw}`) as Hex;
}

/**
 * Parse and cross-check env and deployments. Pure: pass the env and the two
 * JSON documents (the defaults are the real process env and bundled files).
 */
export function parseLiveConfig(
  env: Env = process.env,
  ensDeployment: unknown = ensDeploymentJson,
  governanceDeployment: unknown = governanceDeploymentJson,
): LiveConfig {
  const deployerKey = privateKey(env, 'DEPLOYER_PRIVATE_KEY');
  const agentKey = privateKey(env, 'AGENT_PRIVATE_KEY');
  const deployer = privateKeyToAccount(deployerKey).address.toLowerCase() as Hex;
  const agent = privateKeyToAccount(agentKey).address.toLowerCase() as Hex;
  if (deployer === agent) fail('DEPLOYER_PRIVATE_KEY and AGENT_PRIVATE_KEY must be different keys');

  const rpcUrl = env.SEPOLIA_RPC_URL?.trim() || DEFAULT_SEPOLIA_RPC_URL;
  if (!/^https?:\/\//.test(rpcUrl)) fail('SEPOLIA_RPC_URL must be an http(s) URL');

  const e = obj(ensDeployment, 'deployments/sepolia.json');
  const ensWhat = 'deployments/sepolia.json';
  if (e.chainId !== SEPOLIA_CHAIN_ID) fail(`${ensWhat}.chainId is not ${SEPOLIA_CHAIN_ID} (run the ens setup script)`);
  const parent = str(e, 'parent', ensWhat).toLowerCase();
  if (!/^[a-z0-9-]+\.eth$/.test(parent)) fail(`${ensWhat}.parent must be a .eth 2LD`);
  const ensOwner = address(e, 'owner', ensWhat);
  const relayer = address(e, 'relayer', ensWhat);
  if (ensOwner !== deployer) fail(`${ensWhat}.owner is not the DEPLOYER_PRIVATE_KEY address`);
  if (relayer !== deployer) fail(`${ensWhat}.relayer is not the DEPLOYER_PRIVATE_KEY address`);
  const ensAgent = e.agent === undefined ? undefined : address(e, 'agent', ensWhat);
  if (ensAgent !== agent) fail(`${ensWhat}.agent is not the AGENT_PRIVATE_KEY address (rerun setup with AGENT_ADDRESS)`);
  const pins = obj(e.pins, `${ensWhat}.pins`);

  const g = obj(governanceDeployment, 'deployments/sepolia-governance.json');
  const govWhat = 'deployments/sepolia-governance.json';
  if (g.chainId !== SEPOLIA_CHAIN_ID) fail(`${govWhat}.chainId is not ${SEPOLIA_CHAIN_ID} (run the governance setup script)`);
  if (address(g, 'owner', govWhat) !== deployer) fail(`${govWhat}.owner is not the DEPLOYER_PRIVATE_KEY address`);
  if (address(g, 'agent', govWhat) !== agent) fail(`${govWhat}.agent is not the AGENT_PRIVATE_KEY address`);

  return {
    rpcUrl,
    chainId: SEPOLIA_CHAIN_ID,
    deployerKey,
    deployer,
    agentKey,
    agent,
    ens: {
      parent,
      userRegistry: address(e, 'userRegistry', ensWhat),
      permissionedResolver: address(e, 'permissionedResolver', ensWhat),
      pins: {
        recordName: str(pins, 'recordName', `${ensWhat}.pins`).toLowerCase(),
        key: str(pins, 'key', `${ensWhat}.pins`),
      },
    },
    governance: {
      account: address(g, 'account', govWhat),
      gate: address(g, 'gate', govWhat),
      token: address(g, 'token', govWhat),
    },
  };
}
