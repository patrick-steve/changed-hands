import { DemoError } from './errors';
import type {
  AgentRequest,
  Hex,
  OverrideRequest,
  PayRequest,
  RevokeRequest,
  SessionRequest,
  TakeRequest,
} from './types';

/** Input validation for /api routes. Every failure is a 400 `{ error }`. */

const bad = (message: string) => new DemoError(400, message);

function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw bad('Request body must be a JSON object.');
  }
  return body as Record<string, unknown>;
}

const ENS_NAME = /^(?=.{3,255}$)([a-z0-9-]+\.)+eth$/;
const MAX_MESSAGE_LENGTH = 2000;

/** A lowercase ENS name ending in .eth, e.g. "alice-7k2q.soter-demo.eth". */
export function parseName(value: unknown, field = 'name'): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw bad(`"${field}" is required.`);
  }
  const name = value.trim().toLowerCase();
  if (!ENS_NAME.test(name)) throw bad(`"${field}" must be an ENS name ending in .eth.`);
  return name;
}

/** A positive decimal USDC amount; numbers are accepted and stringified. */
export function parseAmount(value: unknown): string {
  const raw = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  if (typeof raw !== 'string' || !/^\d+(\.\d{1,6})?$/.test(raw.trim())) {
    throw bad('"amount" must be a positive decimal string, e.g. "5".');
  }
  const amount = raw.trim();
  if (Number(amount) <= 0) throw bad('"amount" must be greater than 0.');
  return amount;
}

/** POST /api/session takes `{}` (an empty body is fine). */
export function parseSessionRequest(body: unknown): SessionRequest {
  asObject(body);
  return {};
}

export function parsePayRequest(body: unknown): PayRequest {
  const o = asObject(body);
  return { name: parseName(o.name), amount: parseAmount(o.amount) };
}

export function parseTakeRequest(body: unknown): TakeRequest {
  return { name: parseName(asObject(body).name) };
}

export function parseRevokeRequest(body: unknown): RevokeRequest {
  return { name: parseName(asObject(body).name) };
}

export function parseAgentRequest(body: unknown): AgentRequest {
  const o = asObject(body);
  const name = parseName(o.name);
  if (typeof o.message !== 'string' || o.message.trim() === '') {
    throw bad('"message" is required.');
  }
  if (o.message.length > MAX_MESSAGE_LENGTH) {
    throw bad(`"message" must be at most ${MAX_MESSAGE_LENGTH} characters.`);
  }
  return { name, message: o.message.trim() };
}

export function parseOverrideRequest(body: unknown): OverrideRequest {
  const o = asObject(body);
  const name = parseName(o.name);
  const signature = o.signature;
  if (signature === 'demo-owner') return { name, signature };
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]+$/.test(signature)) {
    throw bad('"signature" must be a 0x-prefixed hex signature or "demo-owner".');
  }
  return { name, signature: signature as Hex };
}
