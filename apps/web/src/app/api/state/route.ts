/** GET /api/state?name=: live read of owner, ENSv2 version, expiry and pin. */
import { getBackend } from '@/lib/api/backend';
import { handle, queryParam, methodNotAllowed } from '@/lib/api/http';
import { parseName } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Live Sepolia txs wait for ~12 s blocks (up to three in a row); see API.md "Live backend".
export const maxDuration = 120;

export async function GET(req: Request) {
  return handle(async () => getBackend().getState(parseName(queryParam(req, 'name'))));
}

const notAllowed = methodNotAllowed('GET');
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
