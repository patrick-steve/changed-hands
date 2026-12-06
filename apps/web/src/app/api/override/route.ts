/** POST /api/override: owner-signed "Pay new owner" ('demo-owner' = server signs). */
import { getBackend } from '@/lib/api/backend';
import { handle, readJson, methodNotAllowed } from '@/lib/api/http';
import { rateLimit } from '@/lib/api/ratelimit';
import { parseOverrideRequest } from '@/lib/api/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Live Sepolia txs wait for ~12 s blocks (up to three in a row); see API.md "Live backend".
export const maxDuration = 120;

export async function POST(req: Request) {
  return handle(async () => {
    rateLimit(req, 'override');
    return getBackend().override(parseOverrideRequest(await readJson(req)));
  });
}

const notAllowed = methodNotAllowed('POST');
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
