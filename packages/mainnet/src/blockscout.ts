import { BASE_REGISTRAR_V1, BENS_BASE, BLOCKSCOUT_BASE, ETH_REGISTRY_V2 } from './constants';
import { getJson } from './http';
import type { Hex } from './types';

/**
 * Only the v2 REST API is used. Blockscout's Etherscan-style `/api?module=logs`
 * and `/api/eth-rpc` share a bucket that 429s for ~30 minutes after a handful
 * of keyless calls, whereas v2 allows 180 req per window (measured).
 */

/** Optional BLOCKSCOUT_API_KEY lifts the keyless rate limit. */
const bs = (path: string) => {
  const key = process.env.BLOCKSCOUT_API_KEY;
  return `${BLOCKSCOUT_BASE}${path}${key ? `${path.includes('?') ? '&' : '?'}apikey=${key}` : ''}`;
};

export interface TokenTransferItem {
  transaction_hash: Hex;
  block_number?: number;
  timestamp: string;
  type?: string;
  from: { hash: Hex };
  to: { hash: Hex };
  token: { address_hash?: Hex; address?: Hex; symbol?: string; decimals?: string | null };
  total: { value: string; decimals?: string | null };
}

interface TokenTransfersPage {
  items: TokenTransferItem[];
  next_page_params: Record<string, string | number | null> | null;
}

function withNext(q: URLSearchParams, next: TokenTransfersPage['next_page_params']) {
  if (next) for (const [k, v] of Object.entries(next)) if (v !== null) q.set(k, String(v));
}

/**
 * Inbound ERC-20 transfers to `address`, newest first, as paged by Blockscout.
 * Calls `onItems` for each page; stop paging by returning true.
 */
export async function walkInboundTokenTransfers(
  address: Hex,
  onItems: (items: TokenTransferItem[]) => boolean,
  maxPages = 20,
): Promise<void> {
  let next: TokenTransfersPage['next_page_params'] = null;
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams({ type: 'ERC-20', filter: 'to' });
    withNext(q, next);
    const res: TokenTransfersPage = await getJson(bs(`/api/v2/addresses/${address}/token-transfers?${q}`));
    if (onItems(res.items) || !res.next_page_params) return;
    next = res.next_page_params;
  }
}

export interface Mint {
  txHash: Hex;
  blockNumber: number;
  /** unix seconds */
  at: number;
  to: Hex;
}

/**
 * The oldest mint (transfer from the zero address) of one ETHRegistry token id
 * (ERC-1155 instance). Null if the instance has no recorded mint.
 */
export async function getTokenMint(tokenId: bigint): Promise<Mint | null> {
  let next: TokenTransfersPage['next_page_params'] = null;
  let oldest: TokenTransferItem | undefined;
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams();
    withNext(q, next);
    const qs = q.toString();
    const res: TokenTransfersPage = await getJson(bs(`/api/v2/tokens/${ETH_REGISTRY_V2}/instances/${tokenId}/transfers${qs ? `?${qs}` : ''}`));
    for (const t of res.items) {
      if (/^0x0{40}$/.test(t.from.hash)) oldest = t; // newest-first: last match is the oldest mint
    }
    if (!res.next_page_params) break;
    next = res.next_page_params;
  }
  if (!oldest) return null;
  return {
    txHash: oldest.transaction_hash,
    blockNumber: oldest.block_number ?? 0,
    at: Math.floor(Date.parse(oldest.timestamp) / 1000),
    to: oldest.to.hash,
  };
}

/**
 * Last holder of a .eth name's ENSv1 token (BaseRegistrar ERC-721): the `to`
 * of its newest transfer. This is who held the name when it lapsed. The v1
 * registry's `owner` can be a stale controller left over from registration.
 */
export async function getV1TokenHolder(tokenId: bigint): Promise<Hex | null> {
  const res: TokenTransfersPage = await getJson(bs(`/api/v2/tokens/${BASE_REGISTRAR_V1}/instances/${tokenId}/transfers`));
  const newest = res.items[0];
  return newest && !/^0x0{40}$/.test(newest.to.hash) ? newest.to.hash : null;
}

/** Current coin price in USD from Blockscout stats (null if unavailable). */
export async function getEthUsd(): Promise<number | null> {
  const res = await getJson<{ coin_price?: string | null }>(bs('/api/v2/stats'));
  const n = Number(res.coin_price);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** ENSv1 domain as indexed by Blockscout's BENS (owner survives Graveyard clean-up). */
export async function getBensDomain(name: string): Promise<{ owner?: Hex; wrappedOwner?: Hex; registrant?: Hex } | null> {
  try {
    const res = await getJson<{ owner?: { hash: Hex } | null; wrapped_owner?: { hash: Hex } | null; registrant?: { hash: Hex } | null }>(
      `${BENS_BASE}/api/v1/1/domains/${encodeURIComponent(name)}`,
    );
    return { owner: res.owner?.hash, wrappedOwner: res.wrapped_owner?.hash, registrant: res.registrant?.hash };
  } catch {
    return null; // 404 = unknown to BENS; treat any failure as "no extra info"
  }
}
