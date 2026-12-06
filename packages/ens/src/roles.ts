// ENSv2 role bitmaps (RegistryRolesLib, PermissionedResolverLib), as recorded
// in spike.md A3/A4. Each role's admin role is the role shifted left by 128.

/** Every role and every admin role (each nybble = 1). What the ENS app grants a new registry owner. */
export const ALL_ROLES = BigInt(`0x${'1'.repeat(64)}`);

export const REGISTRY_ROLES = {
  REGISTRAR: 1n << 0n,
  REGISTER_RESERVED: 1n << 4n,
  SET_PARENT: 1n << 8n,
  UNREGISTER: 1n << 12n,
  RENEW: 1n << 16n,
  SET_SUBREGISTRY: 1n << 20n,
  SET_RESOLVER: 1n << 24n,
} as const;

export const RESOLVER_ROLES = {
  /** setAddress on a resource keccak256(abi.encodePacked(coinType)); as a root role, any coin type. */
  SET_ADDRESS: 1n << 0n,
  /** setText on a resource keccak256(key). */
  SET_TEXT: 1n << 4n,
} as const;

/** ENSIP-11 coin type for Ethereum mainnet addresses. */
export const COIN_TYPE_ETH = 60n;
