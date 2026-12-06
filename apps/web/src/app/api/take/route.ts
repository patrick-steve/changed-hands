/** POST /api/take: the relayer re-registers the name to a fresh burner wallet. */
import { getBackend } from '@/lib/api/backend';
import { handle, readJson } from '@/lib/api/http';
import { parseTakeRequest } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handle(async () => getBackend().take(parseTakeRequest(await readJson(req))));
}
