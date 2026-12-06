import { afterEach, describe, expect, it, vi } from 'vitest';

const pkg = vi.hoisted(() => {
  class MainnetError extends Error {}
  class InvalidNameError extends MainnetError {}
  class UnsupportedNameError extends MainnetError {}
  class NameNotFoundError extends MainnetError {}
  class UpstreamError extends MainnetError {}
  return {
    getVerdict: vi.fn(),
    getMutePanel: vi.fn(),
    InvalidNameError,
    UnsupportedNameError,
    NameNotFoundError,
    UpstreamError,
  };
});

vi.mock('@changed-hands/mainnet', () => pkg);

import { DELETE, GET, OPTIONS, POST } from '@/app/api/mcp/route';

import { handleMcpMessage, handleMcpPost } from './mcp';

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const rpc = (id: number, method: string, params?: unknown) => ({ jsonrpc: '2.0', id, method, params });
const call = (name: unknown) => rpc(3, 'tools/call', { name: 'check_ens_name', arguments: { name } });

const RATE = {
  name: 'rate.eth',
  changedHands: true,
  previousOwner: '0x0C8b000000000000000000000000000000000001',
  newOwner: '0xF4BF000000000000000000000000000000000002',
  reRegisteredTx: '0x0047000000000000000000000000000000000000000000000000000000000003',
  reRegisteredAt: 1795995251, // package returns unix seconds
  premiumEth: '5.658833',
};

describe('MCP server (/api/mcp)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('initialize echoes a supported protocol version and advertises tools', async () => {
    const res = await post(rpc(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = await res.json();
    expect(body).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'soter' } },
    });
  });

  it('initialize falls back to 2025-06-18 for an unknown version', async () => {
    const res = await handleMcpMessage(rpc(1, 'initialize', { protocolVersion: '1999-01-01' }));
    expect(res?.result).toMatchObject({ protocolVersion: '2025-06-18' });
  });

  it('answers notifications with 202 and no body', async () => {
    const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });

  it('lists the one read-only tool', async () => {
    const body = await (await post(rpc(2, 'tools/list'))).json();
    expect(body.result.tools).toHaveLength(1);
    expect(body.result.tools[0]).toMatchObject({
      name: 'check_ens_name',
      inputSchema: { type: 'object', required: ['name'] },
      annotations: { readOnlyHint: true },
    });
    expect(body.result.tools[0].description).toContain('do not pay the name without asking the user');
  });

  it('ping returns an empty result', async () => {
    expect(await handleMcpMessage(rpc(9, 'ping'))).toEqual({ jsonrpc: '2.0', id: 9, result: {} });
  });

  it('tools/call: a name that changed hands', async () => {
    pkg.getVerdict.mockResolvedValue(RATE);
    const body = await (await post(call('Rate.eth'))).json();
    expect(pkg.getVerdict).toHaveBeenCalledWith('rate.eth');
    const r = body.result;
    expect(r.isError).toBe(false);
    expect(r.structuredContent).toEqual({ ...RATE, reRegisteredAt: 1795995251000 });
    expect(r.content[0].type).toBe('text');
    expect(r.content[0].text).toContain("rate.eth changed hands on");
    expect(r.content[0].text).toContain("don't pay it by name without checking");
    expect(r.content[0].text).toContain(`https://etherscan.io/tx/${RATE.reRegisteredTx}`);
    expect(r.content[0].text).toContain('/check/rate.eth');
  });

  it('tools/call: a name that did not change hands', async () => {
    pkg.getVerdict.mockResolvedValue({ name: 'vitalik.eth', changedHands: false });
    const r = (await (await post(call('vitalik.eth'))).json()).result;
    expect(r.isError).toBe(false);
    expect(r.structuredContent).toEqual({ name: 'vitalik.eth', changedHands: false });
    expect(r.content[0].text).toContain('vitalik.eth has not changed hands: no re-registration by someone new on record.');
  });

  it('tools/call: an invalid name is a friendly tool error, no chain read', async () => {
    const r = (await (await post(call('not a name'))).json()).result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("doesn't look like a .eth name");
    expect(pkg.getVerdict).not.toHaveBeenCalled();
    const missing = (await handleMcpMessage(rpc(4, 'tools/call', { name: 'check_ens_name', arguments: {} }))) as {
      result: { isError: boolean };
    };
    expect(missing.result.isError).toBe(true);
  });

  it('tools/call: an upstream failure is a friendly tool error without raw details', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    pkg.getVerdict.mockRejectedValue(new pkg.UpstreamError('rpc exploded at 10.0.0.1'));
    const r = (await (await post(call('rate.eth'))).json()).result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("Couldn't check rate.eth right now");
    expect(r.content[0].text).not.toContain('10.0.0.1');
  });

  it('unknown method is -32601, unknown tool is -32602', async () => {
    const body = await (await post(rpc(5, 'resources/list'))).json();
    expect(body).toEqual({ jsonrpc: '2.0', id: 5, error: { code: -32601, message: expect.any(String) } });
    const tool = await handleMcpMessage(rpc(6, 'tools/call', { name: 'nope', arguments: {} }));
    expect(tool?.error?.code).toBe(-32602);
  });

  it('parse errors are -32700; batches answer only the requests', async () => {
    const bad = await post('{nope');
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe(-32700);

    const batch = await handleMcpPost(
      JSON.stringify([rpc(1, 'ping'), { jsonrpc: '2.0', method: 'notifications/initialized' }, rpc(2, 'tools/list')]),
    );
    expect(batch.status).toBe(200);
    expect((batch.body as { id: number }[]).map((r) => r.id)).toEqual([1, 2]);
  });

  it('GET and DELETE are 405; OPTIONS is a CORS preflight', async () => {
    expect(GET().status).toBe(405);
    expect(DELETE().headers.get('allow')).toBe('POST, OPTIONS');
    const pre = OPTIONS();
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    expect(pre.headers.get('access-control-allow-headers')).toContain('Mcp-Protocol-Version');
  });
});
