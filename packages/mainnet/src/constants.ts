import type { Hex } from './types';

export const DEFAULT_RPC_URL = 'https://ethereum-rpc.publicnode.com';
/** Tried in turn when the primary RPC answers null for a mined tx's receipt. */
export const RECEIPT_FALLBACK_RPC_URLS = ['https://eth.drpc.org', 'https://ethereum-rpc.publicnode.com'];
export const BLOCKSCOUT_BASE = 'https://eth.blockscout.com';
export const BENS_BASE = 'https://bens.services.blockscout.com';

// ENSv2 (mainnet, live since 27 Oct 2026)
export const ETH_REGISTRAR_V2: Hex = '0xd6d8369e55c94ae8afa714e6cf7ab5be54d5cc81';
export const ETH_REGISTRY_V2: Hex = '0xf60aba43e1f7f3dab1186ff03b561401c9df85e2';
/** Burn address for migrated v1 tokens; never a real "previous owner". */
export const GRAVEYARD: Hex = '0xda021a2c1c2f99574d861ef8c6fa745851beb7f6';
export const MIGRATION_CONTROLLER: Hex = '0xab821ca676cf2e0790fa273526a165cfa86aeb64';

// ENSv1 (legacy) contracts, used to recover the previous owner
export const ENS_REGISTRY_V1: Hex = '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e';
export const BASE_REGISTRAR_V1: Hex = '0x57f1887a8BF19b14fC0dF6Fd9B2acc9Af147eA85';
export const NAME_WRAPPER_V1: Hex = '0xD4416b13d2b3a9aBae7AcD5D6C2BbDBE25686401';

export const USDC: Hex = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

/** mute.eth demo window: October 2026 (UTC), end exclusive. */
export const MUTE_NAME = 'mute.eth';
export const MUTE_WINDOW = {
  from: Date.UTC(2026, 9, 1) / 1000,
  to: Date.UTC(2026, 10, 1) / 1000,
} as const;

export const CACHE_TTL_MS = 5 * 60 * 1000;
export const REQUEST_TIMEOUT_MS = 10_000;
