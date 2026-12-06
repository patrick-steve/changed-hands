/**
 * A stateless remote MCP server (Streamable HTTP, spec 2025-06-18, JSON
 * responses only) exposing one read-only tool, `check_ens_name`. Hand-rolled
 * JSON-RPC so the web app needs no new dependency. The route
 * (app/api/mcp/route.ts) is a thin wrapper around `handleMcpPost`.
 */
import { lookupErrorMessage, lookupVerdict, PUBLIC_SITE_URL, verdictSentence } from './lookup';
import type { MainnetVerdict } from './types';

export const LATEST_PROTOCOL_VERSION = '2025-06-18';
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
export const SERVER_INFO = { name: 'soter', title: 'Soter', version: '0.1.0' };

export const TOOL_NAME = 'check_ens_name';

export const CHECK_TOOL = {
  name: TOOL_NAME,
  title: 'Check an ENS name before paying it',
  description:
    'Before paying an ENS name, check whether it changed hands (expired and was re-registered by someone new) on Ethereum mainnet. ' +
    'If changedHands is true, do not pay the name without asking the user.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'A .eth name, e.g. "rate.eth".' },
    },
    required: ['name'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      changedHands: { type: 'boolean' },
      previousOwner: { type: 'string', description: 'Owner before the re-registration.' },
      newOwner: { type: 'string', description: 'Owner after the re-registration.' },
      reRegisteredTx: { type: 'string', description: 'Mainnet tx hash of the re-registration.' },
      reRegisteredAt: { type: 'number', description: 'Re-registration time, epoch milliseconds.' },
      premiumEth: { type: 'string', description: 'Approximate premium paid, in ETH at today’s price.' },
    },
    required: ['name', 'changedHands'],
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};

const INSTRUCTIONS =
  'Soter checks whether an ENS name changed hands on Ethereum mainnet. Call check_ens_name before sending any payment to a .eth name; ' +
  'if it changed hands, stop and ask the user before paying.';

export type JsonRpcId = string | number | null;
export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface McpDeps {
  lookup: (name: unknown) => Promise<MainnetVerdict>;
}

const defaultDeps: McpDeps = { lookup: lookupVerdict };

const ok = (id: JsonRpcId, result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result });
const fail = (id: JsonRpcId, code: number, message: string): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function validId(v: unknown): v is string | number {
  return typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
}

async function callCheck(args: unknown, deps: McpDeps) {
  const raw = isObject(args) ? args.name : undefined;
  const shown = typeof raw === 'string' && raw.trim() ? raw.trim() : 'that name';
  try {
    const v = await deps.lookup(raw);
    const lines = [verdictSentence(v)];
    if (v.changedHands) {
      if (v.previousOwner) lines.push(`Previous owner: ${v.previousOwner}`);
      if (v.newOwner) lines.push(`New owner: ${v.newOwner}`);
      if (v.reRegisteredTx) lines.push(`Re-registration tx: https://etherscan.io/tx/${v.reRegisteredTx}`);
    }
    lines.push(`Details: ${PUBLIC_SITE_URL}/check/${encodeURIComponent(v.name)}`);
    return {
      content: [{ type: 'text', text: lines.join('\n') }],
      structuredContent: { ...v },
      isError: false,
    };
  } catch (err) {
    return { content: [{ type: 'text', text: lookupErrorMessage(err, shown) }], isError: true };
  }
}

/**
 * Handles one JSON-RPC message. Returns null when no response is due
 * (notifications, and responses sent to us by the client).
 */
export async function handleMcpMessage(msg: unknown, deps: McpDeps = defaultDeps): Promise<JsonRpcResponse | null> {
  if (!isObject(msg)) return fail(null, -32600, 'Invalid Request');
  const hasId = 'id' in msg && msg.id !== undefined;
  // A client's response to a server request: nothing to answer.
  if (typeof msg.method !== 'string') {
    if (hasId && ('result' in msg || 'error' in msg)) return null;
    return fail(validId(msg.id) ? msg.id : null, -32600, 'Invalid Request');
  }
  if (!hasId) return null; // notification, e.g. notifications/initialized
  if (!validId(msg.id) || msg.jsonrpc !== '2.0') return fail(validId(msg.id) ? msg.id : null, -32600, 'Invalid Request');
  const id = msg.id;
  const params = isObject(msg.params) ? msg.params : {};

  switch (msg.method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      const protocolVersion =
        typeof asked === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(asked) ? asked : LATEST_PROTOCOL_VERSION;
      return ok(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, { tools: [CHECK_TOOL] });
    case 'tools/call': {
      if (params.name !== TOOL_NAME) return fail(id, -32602, `Unknown tool: ${String(params.name)}`);
      return ok(id, await callCheck(params.arguments, deps));
    }
    default:
      return fail(id, -32601, `Method not found: ${msg.method}`);
  }
}

/** HTTP outcome of one POST: 202 with no body when nothing needs answering. */
export interface McpHttpResult {
  status: number;
  body: JsonRpcResponse | JsonRpcResponse[] | null;
}

/** Handles a POST body (raw text): one message or a batch array. */
export async function handleMcpPost(text: string, deps: McpDeps = defaultDeps): Promise<McpHttpResult> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: 400, body: fail(null, -32700, 'Parse error') };
  }
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return { status: 400, body: fail(null, -32600, 'Invalid Request') };
    const out = (await Promise.all(parsed.map((m) => handleMcpMessage(m, deps)))).filter(
      (r): r is JsonRpcResponse => r !== null,
    );
    return out.length ? { status: 200, body: out } : { status: 202, body: null };
  }
  const res = await handleMcpMessage(parsed, deps);
  return res ? { status: 200, body: res } : { status: 202, body: null };
}
