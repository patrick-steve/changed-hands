/** POST /api/override: owner-signed "Pay new owner" ('demo-owner' = server signs). */
import { getBackend } from '@/lib/api/backend';
import { handle, readJson } from '@/lib/api/http';
import { parseOverrideRequest } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => getBackend().override(parseOverrideRequest(await readJson(req))));
}
