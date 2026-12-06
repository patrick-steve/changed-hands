import { createPublicClient, http, namehash, parseAbi, zeroAddress, type PublicClient } from 'viem';
import { mainnet } from 'viem/chains';
import { DEFAULT_RPC_URL, ENS_REGISTRY_V1, NAME_WRAPPER_V1, REQUEST_TIMEOUT_MS } from './constants';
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

const registryAbi = parseAbi(['function owner(bytes32 node) view returns (address)']);
const wrapperAbi = parseAbi(['function ownerOf(uint256 id) view returns (address)']);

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

