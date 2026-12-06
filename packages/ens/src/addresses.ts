// ENSv2 contract addresses. Sepolia values were verified on Blockscout during
// the hour-0 spike (coordination/private/spike.md, section A); PRD section 8 is
// binding where it differs from older docs.
import type { Hex } from '@changed-hands/core';

export interface EnsV2Addresses {
  chainId: number;
  /** PermissionedRegistry that holds every 2LD label (`foo` in `foo.eth`). */
  ethRegistry: Hex;
  /** Commit/reveal registrar for 2LDs; payment is ERC-20 only. */
  ethRegistrar: Hex;
  /** ENS Universal Resolver proxy (same address on every chain). */
  universalResolver: Hex;
  /** Deploys UserRegistry / PermissionedResolver proxies: deployProxy(impl, salt, initData). */
  verifiableFactory?: Hex;
  /**
   * UserRegistry implementation to clone. PRD section 8: use 0x9BD8… (deployed by the
   * ENS deployer, used by the ENS app), not 0x0822… from older docs.
   */
  userRegistryImpl?: Hex;
  /** Per-user PermissionedResolver implementation (EAC-scoped record setters). */
  permissionedResolverImpl?: Hex;
  /** MockERC20 "USDC", 6 dp, public mint (and a public nuke: re-mint before demos). */
  mockUsdc?: Hex;
}

export const UNIVERSAL_RESOLVER: Hex = '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe';

export const SEPOLIA: EnsV2Addresses = {
  chainId: 11155111,
  ethRegistry: '0xD4eBcbBdF463C9c45784603Db0dDD499BC44A8B4',
  ethRegistrar: '0xf633e7FC17e2bbE0D0965D18ec1821dcB754a3d3',
  universalResolver: UNIVERSAL_RESOLVER,
  verifiableFactory: '0xDa70306C98E97eCe36F997a21368e53298572991',
  userRegistryImpl: '0x9BD8a88719068D09ecee662f36C0E3856708366a',
  permissionedResolverImpl: '0x115eb53F0c60696633855F90b138178Fb40b2b2C',
  mockUsdc: '0x240b0316Df57887DBBE58b586508b19e633a14aa',
};

export const MAINNET: EnsV2Addresses = {
  chainId: 1,
  ethRegistry: '0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2',
  ethRegistrar: '0xD6D8369e55c94Ae8AFA714E6cF7AB5bE54D5CC81',
  universalResolver: UNIVERSAL_RESOLVER,
};

const BY_CHAIN: Record<number, EnsV2Addresses> = {
  [SEPOLIA.chainId]: SEPOLIA,
  [MAINNET.chainId]: MAINNET,
};

/** ENSv2 addresses for a chain id; throws for chains without an ENSv2 deployment we know of. */
export function addressesFor(chainId: number): EnsV2Addresses {
  const found = BY_CHAIN[chainId];
  if (!found) throw new Error(`No ENSv2 addresses known for chain ${chainId}`);
  return found;
}
