import { privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';

import { DEFAULT_SEPOLIA_RPC_URL, LiveNotConfiguredError, parseLiveConfig } from './config';

// Throwaway test keys (well-known Hardhat accounts #0 and #1). Never funded on Sepolia by us.
const DEPLOYER_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const AGENT_KEY = '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const deployer = privateKeyToAccount(DEPLOYER_KEY).address;
const agent = privateKeyToAccount(`0x${AGENT_KEY}`).address;

const env = { DEPLOYER_PRIVATE_KEY: DEPLOYER_KEY, AGENT_PRIVATE_KEY: AGENT_KEY };
const ens = {
  network: 'sepolia',
  chainId: 11155111,
  parent: 'changedhands-demo.eth',
  owner: deployer,
  relayer: deployer,
  agent,
  pins: { recordName: 'changedhands-demo.eth', key: 'changedhands.pins' },
  userRegistry: '0x1111111111111111111111111111111111111111',
  permissionedResolver: '0x2222222222222222222222222222222222222222',
};
const gov = {
  chainId: 11155111,
  account: '0x3333333333333333333333333333333333333333',
  gate: '0x4444444444444444444444444444444444444444',
  token: '0x240b0316Df57887DBBE58b586508b19e633a14aa',
  owner: deployer,
  agent,
};

describe('parseLiveConfig', () => {
  it('parses a complete setup', () => {
    const cfg = parseLiveConfig(env, ens, gov);
    expect(cfg.deployer).toBe(deployer.toLowerCase());
    expect(cfg.agent).toBe(agent.toLowerCase());
    expect(cfg.agentKey).toBe(`0x${AGENT_KEY}`);
    expect(cfg.rpcUrl).toBe(DEFAULT_SEPOLIA_RPC_URL);
    expect(cfg.ens).toEqual({
      parent: 'changedhands-demo.eth',
      userRegistry: ens.userRegistry,
      permissionedResolver: ens.permissionedResolver,
      pins: { recordName: 'changedhands-demo.eth', key: 'changedhands.pins' },
    });
    expect(cfg.governance.token).toBe(gov.token.toLowerCase());
  });

  it.each([
    ['no deployer key', { AGENT_PRIVATE_KEY: AGENT_KEY }, ens, gov, /DEPLOYER_PRIVATE_KEY is not set/],
    ['bad agent key', { ...env, AGENT_PRIVATE_KEY: 'nope' }, ens, gov, /AGENT_PRIVATE_KEY is not a 32-byte/],
    ['same key twice', { ...env, AGENT_PRIVATE_KEY: DEPLOYER_KEY }, ens, gov, /must be different/],
    ['placeholder ens deployment', env, {}, gov, /sepolia\.json\.chainId/],
    ['placeholder governance deployment', env, ens, {}, /sepolia-governance\.json\.chainId/],
    ['ens agent is another address', env, { ...ens, agent: deployer }, gov, /agent is not the AGENT_PRIVATE_KEY/],
    ['ens setup ran without an agent', env, { ...ens, agent: undefined }, gov, /agent is not the AGENT_PRIVATE_KEY/],
    ['governance owner mismatch', env, ens, { ...gov, owner: agent }, /owner is not the DEPLOYER/],
    ['relayer is not the deployer', env, { ...ens, relayer: agent }, gov, /relayer is not the DEPLOYER/],
    ['bad rpc url', { ...env, SEPOLIA_RPC_URL: 'ws://x' }, ens, gov, /SEPOLIA_RPC_URL/],
  ])('rejects %s', (_label, e, en, g, message) => {
    expect(() => parseLiveConfig(e, en, g)).toThrow(LiveNotConfiguredError);
    expect(() => parseLiveConfig(e, en, g)).toThrow(message);
  });

  it('never puts a key in the error message', () => {
    try {
      parseLiveConfig({ ...env, AGENT_PRIVATE_KEY: DEPLOYER_KEY }, ens, gov);
    } catch (e) {
      expect(String(e)).not.toContain(DEPLOYER_KEY.slice(2));
    }
  });

  it('the bundled placeholder deployments are rejected until setup runs', () => {
    expect(() => parseLiveConfig(env)).toThrow(LiveNotConfiguredError);
  });
});
