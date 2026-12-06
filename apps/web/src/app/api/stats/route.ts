/** GET /api/stats: live re-registration counter. */
import { getBackend } from '@/lib/api/backend';
import { handle } from '@/lib/api/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => getBackend().stats());
}
