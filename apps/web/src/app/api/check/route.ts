/**
 * GET /api/check?name=: did any mainnet name change hands? Returns MainnetVerdict.
 * Live mainnet reads (CDN-cached) regardless of DEMO_MOCK; MAINNET_MOCK=1 uses the mock.
 */
import { methodNotAllowed, queryParam } from '@/lib/api/http';
import { checkMainnet, isMainnetMock, serveMainnet } from '@/lib/api/mainnet';
import { parseName } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return serveMainnet(
    async () => checkMainnet(parseName(queryParam(req, 'name'))),
    async (backend) => backend.check(parseName(queryParam(req, 'name'))),
  );
}

const notAllowed = methodNotAllowed('GET', isMainnetMock);
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
