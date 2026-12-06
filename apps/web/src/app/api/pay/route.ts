/** POST /api/pay: guarded payment. First call pins and pays; later calls check. */
import { getBackend } from '@/lib/api/backend';
import { handle, readJson, methodNotAllowed } from '@/lib/api/http';
import { parsePayRequest } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => getBackend().pay(parsePayRequest(await readJson(req))));
}

const notAllowed = methodNotAllowed('POST');
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
