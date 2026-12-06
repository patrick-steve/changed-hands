// A tiny local JSON-RPC proxy in front of SEPOLIA_RPC_URL for the Hardhat fork.
//
// Why: EDR fetches fork state one storage slot at a time, so a cold run makes
// thousands of sequential requests, and its own disk cache only kicks in for
// blocks older than publicnode keeps state for. This proxy
//   - caches every state read pinned to a concrete block (eth_getStorageAt,
//     eth_getCode, eth_getBalance, eth_getTransactionCount, eth_getBlockByNumber
//     with a hex number, eth_chainId) on disk, so replaying a run at the same
//     FORK_BLOCK is offline and takes seconds;
//   - retries transient failures (publicnode load-balances across nodes, some
//     answer "historical state ... is not available" or 403 for a moment).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

interface RpcRequest {
  jsonrpc: '2.0';
  id: unknown;
  method: string;
  params?: unknown[];
}

const PINNED_METHODS = new Set([
  'eth_getStorageAt',
  'eth_getCode',
  'eth_getBalance',
  'eth_getTransactionCount',
  'eth_getBlockByNumber',
]);

function cacheable(req: RpcRequest): boolean {
  if (req.method === 'eth_chainId' || req.method === 'net_version') return true;
  if (!PINNED_METHODS.has(req.method)) return false;
  const params = req.params ?? [];
  const block = req.method === 'eth_getBlockByNumber' ? params[0] : params[params.length - 1];
  return typeof block === 'string' && /^0x[0-9a-f]+$/i.test(block);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startRpcCache(upstream: string, dir: string): Promise<{ url: string; stats: () => string; close: () => Promise<void> }> {
  mkdirSync(dir, { recursive: true });
  let hits = 0;
  let misses = 0;

  async function forward(req: RpcRequest): Promise<unknown> {
    let last: unknown;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const res = await fetch(upstream, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...req, id: 1 }),
        });
        if (res.status === 403 || res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
        const msg = body.error?.message ?? '';
        if (body.error && /historical state|not available|pruned|rate|limit|timeout/i.test(msg)) throw new Error(msg);
        return body;
      } catch (e) {
        last = e;
        await sleep(250 * 2 ** attempt);
      }
    }
    throw last;
  }

  async function handle(req: RpcRequest): Promise<unknown> {
    if (!cacheable(req)) return { ...((await forward(req)) as object), id: req.id };
    const key = createHash('sha256').update(JSON.stringify([req.method, req.params ?? []])).digest('hex');
    const file = path.join(dir, `${key}.json`);
    if (existsSync(file)) {
      hits++;
      return { jsonrpc: '2.0', id: req.id, result: JSON.parse(readFileSync(file, 'utf8')) };
    }
    misses++;
    const body = (await forward(req)) as { result?: unknown; error?: unknown };
    if (body.error === undefined && body.result !== undefined) writeFileSync(file, JSON.stringify(body.result));
    return { ...body, id: req.id };
  }

  const server: Server = createServer((httpReq, httpRes) => {
    const chunks: Buffer[] = [];
    httpReq.on('data', (c: Buffer) => chunks.push(c));
    httpReq.on('end', async () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as RpcRequest | RpcRequest[];
        const out = Array.isArray(parsed) ? await Promise.all(parsed.map(handle)) : await handle(parsed);
        httpRes.writeHead(200, { 'content-type': 'application/json' });
        httpRes.end(JSON.stringify(out));
      } catch (e) {
        httpRes.writeHead(502, { 'content-type': 'application/json' });
        httpRes.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: String(e) } }));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    stats: () => `rpc cache: ${hits} hits, ${misses} misses`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
