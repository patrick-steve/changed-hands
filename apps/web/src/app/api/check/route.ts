/**
 * GET /api/check?name=: did any mainnet name change hands? Returns MainnetVerdict.
 * Live mainnet reads (CDN-cached) regardless of DEMO_MOCK; MAINNET_MOCK=1 uses the mock.
 * Public and read-only, so it is open to any origin (CORS) for other apps and agents.
 */
import { methodNotAllowed, queryParam } from '@/lib/api/http';
import { checkMainnet, isMainnetMock, serveMainnet } from '@/lib/api/mainnet';
import { parseName } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

export async function GET(req: Request) {
  const res = await serveMainnet(
    async () => checkMainnet(parseName(queryParam(req, 'name'))),
    async (backend) => backend.check(parseName(queryParam(req, 'name'))),
  );
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}

/** CORS preflight. */
export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

const notAllowed = methodNotAllowed('GET', isMainnetMock);
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
