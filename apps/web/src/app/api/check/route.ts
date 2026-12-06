/** GET /api/check?name=: did any mainnet name change hands? Returns MainnetVerdict. */
import { getBackend } from '@/lib/api/backend';
import { handle, queryParam, methodNotAllowed } from '@/lib/api/http';
import { parseName } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => getBackend().check(parseName(queryParam(req, 'name'))));
}

const notAllowed = methodNotAllowed('GET');
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
