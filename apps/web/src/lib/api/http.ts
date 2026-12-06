import { NextResponse } from 'next/server';

import { isMockEnabled } from './backend';
import { DemoError } from './errors';
import type { ApiError } from './types';

/**
 * The one place /api responses are built. Every response, errors included,
 * is uncached and carries `x-demo-mock: 1` while the mock backend is active.
 */
export function respond<T>(body: T, status = 200): NextResponse<T> {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (isMockEnabled()) headers['x-demo-mock'] = '1';
  return NextResponse.json(body, { status, headers });
}

/**
 * Runs a route body and turns its result into JSON. `DemoError` keeps its
 * status; anything else is logged and returned as a generic 500, so the UI
 * can always show its retry state with `{ error }`.
 */
export async function handle<T>(fn: () => Promise<T>): Promise<NextResponse<T | ApiError>> {
  try {
    return respond<T | ApiError>(await fn());
  } catch (err) {
    if (err instanceof DemoError) {
      return respond<ApiError>({ error: err.message }, err.status);
    }
    console.error('[api] unexpected error', err);
    return respond<ApiError>({ error: 'Something went wrong. Please retry.' }, 500);
  }
}

/**
 * Handler for a method a route does not support: 405 `{ error }` with an
 * `Allow` header, built by `respond` like every other response.
 */
export function methodNotAllowed(allow: 'GET' | 'POST') {
  return function notAllowed(): NextResponse<ApiError> {
    const res = respond<ApiError>({ error: 'Method not allowed' }, 405);
    res.headers.set('Allow', allow);
    return res;
  };
}

/** Parses a JSON body. An empty body reads as `{}`; malformed JSON is a 400. */
export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new DemoError(400, 'Request body must be valid JSON.');
  }
}

/** Reads a required query parameter, or throws a 400. */
export function queryParam(req: Request, key: string): string {
  const value = new URL(req.url).searchParams.get(key);
  if (value === null || value.trim() === '') {
    throw new DemoError(400, `Query parameter "${key}" is required.`);
  }
  return value;
}
