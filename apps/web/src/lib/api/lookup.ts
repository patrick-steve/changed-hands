import { getMockBackend } from './backend';
import { DemoError } from './errors';
import { checkMainnet, isMainnetMock } from './mainnet';
import type { MainnetVerdict } from './types';
import { parseName } from './validate';

/**
 * One name check for the share page and the MCP server, the same read as
 * GET /api/check: validates the name (400 DemoError), then reads mainnet
 * (or the mock with MAINNET_MOCK=1). Errors are DemoErrors with sanitised
 * messages (400 invalid, 404 never registered, 503 busy).
 */
export async function lookupVerdict(raw: unknown): Promise<MainnetVerdict> {
  const name = parseName(raw);
  return isMainnetMock() ? getMockBackend().check(name) : checkMainnet(name);
}

/** The public deploy, used for absolute links (share page URLs in MCP answers). */
export const PUBLIC_SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'https://soter-roan.vercel.app');

/** "6 Dec 2026" (UTC) from epoch milliseconds. */
export function verdictDay(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** The plain-English verdict shown on the share page and returned by the MCP tool. */
export function verdictSentence(v: MainnetVerdict): string {
  if (!v.changedHands) return `${v.name} has not changed hands: no re-registration by someone new on record.`;
  const when = v.reRegisteredAt ? ` on ${verdictDay(v.reRegisteredAt)}` : '';
  return `${v.name} changed hands${when}. It now belongs to someone new: don't pay it by name without checking.`;
}

/** A friendly sentence for a failed lookup; raw upstream details never show. */
export function lookupErrorMessage(err: unknown, name: string): string {
  const status = err instanceof DemoError ? err.status : 503;
  if (status === 400) return `"${name}" doesn't look like a .eth name. Try one like rate.eth.`;
  if (status === 404) return `${name} has never been registered, so there's no owner to change hands.`;
  return `Couldn't check ${name} right now: the mainnet data source is busy. Try again in a moment.`;
}
