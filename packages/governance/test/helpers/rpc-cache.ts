import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname } from 'node:path';

/**
 * Memoizing JSON-RPC proxy for fork tests.
 *
 * Hardhat's EDR fork re-requests the same remote account/storage on every eth_call and transaction
 * (measured: ~80% of upstream calls were repeats), and a public RPC answers ~1/s. A Bloxchain
 * meta-transaction then takes ~5 minutes. State at a pinned block never changes, so we memoize
 * block-pinned reads in memory and in a JSONL file (gitignored `cache/`). Re-runs at the same
 * FORK_BLOCK are almost entirely local.
 */
const CACHEABLE = new Set(['eth_getCode', 'eth_getBalance', 'eth_getTransactionCount', 'eth_getStorageAt', 'eth_getBlockByNumber']);

interface RpcItem {
  id: number | string;
  method: string;
  params?: unknown[];
}

/** Only reads pinned to an explicit hex block number are immutable. */
const pinned = (it: RpcItem) =>
  CACHEABLE.has(it.method) && Array.isArray(it.params) && /^0x[0-9a-f]+$/i.test(String(it.params[it.method === 'eth_getBlockByNumber' ? 0 : it.params.length - 1]));

export async function startRpcCache(upstream: string, file: string): Promise<{ url: string; stats: () => { total: number; hits: number }; close: () => Promise<void> }> {
  const cache = new Map<string, unknown>();
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      const [k, v] = JSON.parse(line) as [string, unknown];
      cache.set(k, v);
    }
  }
  let total = 0;
  let hits = 0;

  const server: Server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const parsed = JSON.parse(body) as RpcItem | RpcItem[];
    const items = Array.isArray(parsed) ? parsed : [parsed];
    const answered: unknown[] = [];
    const miss: RpcItem[] = [];
    for (const it of items) {
      total++;
      const key = it.method + JSON.stringify(it.params);
      if (pinned(it) && cache.has(key)) {
        hits++;
        answered.push({ jsonrpc: '2.0', id: it.id, result: cache.get(key) });
      } else miss.push(it);
    }
    try {
      if (miss.length) {
        const r = await fetch(upstream, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(Array.isArray(parsed) ? miss : miss[0]),
        });
        const reply = (await r.json()) as { id: number | string; result?: unknown } | { id: number | string; result?: unknown }[];
        for (const resp of Array.isArray(reply) ? reply : [reply]) {
          const it = miss.find((m) => m.id === resp.id);
          if (it && resp.result !== undefined && pinned(it)) {
            const key = it.method + JSON.stringify(it.params);
            cache.set(key, resp.result);
            appendFileSync(file, `${JSON.stringify([key, resp.result])}\n`);
          }
          answered.push(resp);
        }
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(Array.isArray(parsed) ? answered : answered[0]));
    } catch (e) {
      res.writeHead(502);
      res.end(String(e));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    stats: () => ({ total, hits }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
