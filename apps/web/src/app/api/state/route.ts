/** GET /api/state?name=: live read of owner, ENSv2 version, expiry and pin. */
import { getBackend } from '@/lib/api/backend';
import { handle, queryParam } from '@/lib/api/http';
import { parseName } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => getBackend().getState(parseName(queryParam(req, 'name'))));
}
