/** GET /api/mute: the mainnet mute.eth story panel. */
import { getBackend } from '@/lib/api/backend';
import { handle } from '@/lib/api/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => getBackend().mute());
}
