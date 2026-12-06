/** POST /api/session: creates the visitor's own demo name, owned by owner A. */
import { getBackend } from '@/lib/api/backend';
import { handle, readJson } from '@/lib/api/http';
import { parseSessionRequest } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => {
    parseSessionRequest(await readJson(req));
    return getBackend().createSession();
  });
}
