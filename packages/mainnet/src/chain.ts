import { createPublicClient, hexToBigInt, http, labelhash, namehash, parseAbi, zeroAddress, type PublicClient } from 'viem';
import { mainnet } from 'viem/chains';
import { BASE_REGISTRAR_V1, DEFAULT_RPC_URL, RECEIPT_FALLBACK_RPC_URLS, ENS_REGISTRY_V1, ETH_REGISTRY_V2, NAME_WRAPPER_V1, REQUEST_TIMEOUT_MS } from './constants';
import type { Hex } from './types';

let client: PublicClient | undefined;
let clientUrl: string | undefined;

/** Lazily built so MAINNET_RPC_URL is read at call time. One retry, hard timeout. */
export function getClient(): PublicClient {
  const url = process.env.MAINNET_RPC_URL || DEFAULT_RPC_URL;
  if (!client || clientUrl !== url) {
    client = createPublicClient({
      chain: mainnet,
      transport: http(url, { timeout: REQUEST_TIMEOUT_MS, retryCount: 1, retryDelay: 700 }),
    }) as PublicClient;
    clientUrl = url;
  }
  return client;
}

const receiptClients = new Map<string, PublicClient>();

/**
 * Clients to ask for a receipt, primary first. Public nodes intermittently
 * answer null for an old mined tx (seen from Vercel), so a second provider
 * gets a turn before we give up.
 */
export function getReceiptClients(): PublicClient[] {
  const primary = process.env.MAINNET_RPC_URL || DEFAULT_RPC_URL;
  const rest = RECEIPT_FALLBACK_RPC_URLS.filter((u) => u !== primary).map((u) => {
    let c = receiptClients.get(u);
    if (!c) {
      c = createPublicClient({ chain: mainnet, transport: http(u, { timeout: REQUEST_TIMEOUT_MS, retryCount: 0 }) }) as PublicClient;
      receiptClients.set(u, c);
    }
    return c;
  });
  return [getClient(), ...rest];
}

const registryAbi = parseAbi(['function owner(bytes32 node) view returns (address)']);
const wrapperAbi = parseAbi(['function ownerOf(uint256 id) view returns (address)']);
const stateAbi = parseAbi([
  'function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))',
]);
const baseRegistrarAbi = parseAbi(['function nameExpires(uint256 id) view returns (uint256)']);

const isZero = (a: string) => a.toLowerCase() === zeroAddress;

/**
 * Current ENSv1 controller of label.eth: the registry owner, resolved through
 * the NameWrapper when the name is wrapped. Returns null when the v1 registry
 * entry was cleared (the Graveyard does that for migrated / expired names).
 */
export async function getV1Owner(label: string): Promise<Hex | null> {
  const c = getClient();
  const node = namehash(`${label}.eth`);
  const owner = await c.readContract({ address: ENS_REGISTRY_V1, abi: registryAbi, functionName: 'owner', args: [node] });
  if (isZero(owner)) return null;
  if (owner.toLowerCase() === NAME_WRAPPER_V1.toLowerCase()) {
    try {
      const wrapped = await c.readContract({ address: NAME_WRAPPER_V1, abi: wrapperAbi, functionName: 'ownerOf', args: [BigInt(node)] });
      return isZero(wrapped) ? null : wrapped;
    } catch {
      return null; // wrapper reverts for expired/unwrapped names
    }
  }
  return owner;
}

/** ETHRegistry `Status` enum. */
export const STATUS = { AVAILABLE: 0, RESERVED: 1, REGISTERED: 2 } as const;

export interface RegistryState {
  status: number;
  expiry: number;
  latestOwner: Hex;
  tokenId: bigint;
}

/** Current ENSv2 state of a label from the ETHRegistry (latest block, not archive data). */
export async function getRegistryState(label: string): Promise<RegistryState> {
  const s = await getClient().readContract({
    address: ETH_REGISTRY_V2,
    abi: stateAbi,
    functionName: 'getState',
    args: [hexToBigInt(labelhash(label))],
  });
  return { status: s.status, expiry: Number(s.expiry), latestOwner: s.latestOwner, tokenId: s.tokenId };
}

/** ENSv1 BaseRegistrar expiry (unix s); 0 means the name never existed in ENSv1. */
export async function getV1Expiry(label: string): Promise<number> {
  const e = await getClient().readContract({
    address: BASE_REGISTRAR_V1,
    abi: baseRegistrarAbi,
    functionName: 'nameExpires',
    args: [hexToBigInt(labelhash(label))],
  });
  return Number(e);
}
