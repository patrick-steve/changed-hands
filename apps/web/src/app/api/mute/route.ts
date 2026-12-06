/**
 * GET /api/mute: the mainnet mute.eth story panel.
 * Live mainnet reads (CDN-cached) regardless of DEMO_MOCK; MAINNET_MOCK=1 uses the mock.
 */
import { methodNotAllowed } from '@/lib/api/http';
import { isMainnetMock, muteMainnet, serveMainnet } from '@/lib/api/mainnet';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return serveMainnet(muteMainnet, (backend) => backend.mute());
}

const notAllowed = methodNotAllowed('GET', isMainnetMock);
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
