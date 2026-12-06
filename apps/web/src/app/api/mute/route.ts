/** GET /api/mute: the mainnet mute.eth story panel. */
import { getBackend } from '@/lib/api/backend';
import { handle, methodNotAllowed } from '@/lib/api/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => getBackend().mute());
}

const notAllowed = methodNotAllowed('GET');
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
