import { BLOCKSCOUT_BASE } from './constants';
import { getJson } from './http';
import { type Hex, UpstreamError } from './types';

export interface RawLog {
  address: Hex;
  topics: Hex[];
  data: Hex;
  blockNumber: bigint;
  /** unix seconds */
  timeStamp: number;
  transactionHash: Hex;
  logIndex: number;
}

interface LegacyLogsResponse {
  status?: string;
  message: string;
  result: unknown;
}

interface LegacyLog {
  address: Hex;
  topics: (Hex | null)[];
  data: Hex;
  blockNumber: string;
  timeStamp: string;
  transactionHash: Hex;
  logIndex: string;
}

/** Optional BLOCKSCOUT_API_KEY lifts the keyless rate limit (10 req / ~35 min window observed). */
const bs = (path: string) => {
  const key = process.env.BLOCKSCOUT_API_KEY;
  return `${BLOCKSCOUT_BASE}${path}${key ? `${path.includes('?') ? '&' : '?'}apikey=${key}` : ''}`;
};

const hexToNum = (h: string) => (h === '0x' || h === '' ? 0 : Number(BigInt(h)));

/**
 * Etherscan-compatible getLogs on Blockscout. Unlike the public RPC (which
 * refuses archive ranges without a token) this filters by indexed topic over
 * the whole chain history in one request, so we never scan block ranges.
 * `topics` is positional: index 0 = topic0 ... ; null/undefined = wildcard.
 */
export async function getLogs(params: {
  address: Hex;
  topics: (Hex | null | undefined)[];
  fromBlock?: bigint | number;
  toBlock?: bigint | number | 'latest';
}): Promise<RawLog[]> {
  const q = new URLSearchParams({
    module: 'logs',
    action: 'getLogs',
    fromBlock: String(params.fromBlock ?? 0),
    toBlock: String(params.toBlock ?? 'latest'),
    address: params.address,
  });
  const set: number[] = [];
  params.topics.forEach((t, i) => {
    if (t) {
      q.set(`topic${i}`, t);
      set.push(i);
    }
  });
  for (let i = 0; i < set.length - 1; i++) q.set(`topic${set[i]}_${set[i + 1]}_opr`, 'and');

  const res = await getJson<LegacyLogsResponse>(bs(`/api?${q}`));
  if (res.message === 'No logs found') return [];
  if (!Array.isArray(res.result)) {
    throw new UpstreamError(`Blockscout getLogs failed: ${res.message}`);
  }
  return (res.result as LegacyLog[]).map((l) => ({
    address: l.address,
    topics: l.topics.filter((t): t is Hex => !!t),
    data: l.data,
    blockNumber: BigInt(l.blockNumber),
    timeStamp: hexToNum(l.timeStamp),
    transactionHash: l.transactionHash,
    logIndex: hexToNum(l.logIndex),
  }));
}

export interface TokenTransferItem {
  transaction_hash: Hex;
  timestamp: string;
  from: { hash: Hex };
  to: { hash: Hex };
  token: { address_hash?: Hex; address?: Hex; symbol?: string; decimals?: string | null };
  total: { value: string; decimals?: string | null };
}

interface TokenTransfersPage {
  items: TokenTransferItem[];
  next_page_params: Record<string, string | number | null> | null;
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
  let next: Record<string, string | number | null> | null = null;
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams({ type: 'ERC-20', filter: 'to' });
    if (next) for (const [k, v] of Object.entries(next)) if (v !== null) q.set(k, String(v));
    const res: TokenTransfersPage = await getJson(bs(`/api/v2/addresses/${address}/token-transfers?${q}`));
    if (onItems(res.items) || !res.next_page_params) return;
    next = res.next_page_params;
  }
}

/** Current coin price in USD from Blockscout stats (null if unavailable). */
export async function getEthUsd(): Promise<number | null> {
  const res = await getJson<{ coin_price?: string | null }>(bs('/api/v2/stats'));
  const n = Number(res.coin_price);
  return Number.isFinite(n) && n > 0 ? n : null;
}
