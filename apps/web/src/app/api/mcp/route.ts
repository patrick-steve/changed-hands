/**
 * POST /api/mcp: Soter as a remote MCP server (Streamable HTTP, JSON
 * responses, stateless). Add https://soter-roan.vercel.app/api/mcp as a
 * custom connector in Claude. Logic lives in lib/api/mcp.ts.
 */
import { handleMcpPost } from '@/lib/api/mcp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Max-Age': '86400',
};

export async function POST(req: Request) {
  // Accept and Content-Type are read leniently: any POST body that parses as JSON-RPC is served.
  const { status, body } = await handleMcpPost(await req.text());
  const headers = { ...CORS, 'Cache-Control': 'no-store' };
  if (body === null) return new Response(null, { status, headers });
  return Response.json(body, { status, headers });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

// No SSE stream and no sessions: GET and DELETE are not offered.
function notAllowed() {
  return Response.json(
    { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed. POST JSON-RPC to this endpoint.' } },
    { status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS' } },
  );
}
export const GET = notAllowed;
export const DELETE = notAllowed;
