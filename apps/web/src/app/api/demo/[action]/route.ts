/**
 * One serverless function for every stateful demo route.
 *
 * On Vercel each route file deploys as its own function, so a demo session
 * kept in memory by /api/session was invisible to /api/state, /api/pay and the
 * rest. next.config rewrites those paths here, which puts the whole demo in a
 * single function (with Fluid compute, one warm instance serves a visitor's
 * flow). When a shared store is configured (KV_REST_API_URL, see RUNBOOK.md)
 * sessions also survive cold starts and scale-out.
 */
import * as agent from '../../agent/route';
import * as override from '../../override/route';
import * as pay from '../../pay/route';
import * as revoke from '../../revoke/route';
import * as session from '../../session/route';
import * as state from '../../state/route';
import * as take from '../../take/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Live Sepolia txs wait for ~12 s blocks (up to three in a row); see API.md "Live backend".
export const maxDuration = 120;

type Handler = (req: Request) => Promise<Response> | Response;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type RouteModule = Partial<Record<Method, Handler>>;

const routes: Record<string, RouteModule> = { agent, override, pay, revoke, session, state, take };

type Ctx = { params: Promise<{ action: string }> };

async function dispatch(method: Method, req: Request, ctx: Ctx): Promise<Response> {
  const { action } = await ctx.params;
  const handler = routes[action]?.[method];
  if (!handler) return Response.json({ error: 'Not found' }, { status: 404 });
  return handler(req);
}

export const GET = (req: Request, ctx: Ctx) => dispatch('GET', req, ctx);
export const POST = (req: Request, ctx: Ctx) => dispatch('POST', req, ctx);
export const PUT = (req: Request, ctx: Ctx) => dispatch('PUT', req, ctx);
export const PATCH = (req: Request, ctx: Ctx) => dispatch('PATCH', req, ctx);
export const DELETE = (req: Request, ctx: Ctx) => dispatch('DELETE', req, ctx);
