/** POST /api/revoke: owner revokes the agent's pin-writing role. */
import { getBackend } from '@/lib/api/backend';
import { handle, readJson } from '@/lib/api/http';
import { parseRevokeRequest } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => getBackend().revoke(parseRevokeRequest(await readJson(req))));
}
