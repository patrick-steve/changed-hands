// The one tool the agent has. It calls Guard.safePay(name, amount) with NO options:
// the model can never pass confirmTransfer or overrideBy, and there is no other
// payment path. Overrides happen only on the separate API override route.
import { tryNormalizeName } from '@changed-hands/core';
import type { Guard, SafePayResult } from '@changed-hands/core';

/** Largest amount (test USDC) a single agent payment may carry. */
export const MAX_AMOUNT = 100;
const MAX_DECIMALS = 6;

export interface PayInput {
  name: string;
  amount: string;
}

export interface PayToolCall {
  tool: 'pay';
  input: PayInput;
  result: SafePayResult;
}

export type PayValidation = { ok: true; input: PayInput } | { ok: false; error: string };

const LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';
const NAME_RE = new RegExp(`^${LABEL}(?:\\.${LABEL})+$`);
const AMOUNT_RE = new RegExp(`^\\d+(?:\\.\\d{1,${MAX_DECIMALS}})?$`);

/**
 * Validate raw tool input from the model. Only `name` and `amount` are ever read:
 * any other field (confirmTransfer, overrideBy, ...) is dropped, never forwarded.
 */
export function validatePayInput(raw: unknown, maxAmount: number = MAX_AMOUNT): PayValidation {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'pay input must be an object with name and amount.' };
  }
  const { name: rawName, amount: rawAmount } = raw as Record<string, unknown>;

  if (typeof rawName !== 'string') return { ok: false, error: 'name must be a string such as alice.demo.eth.' };
  const name = tryNormalizeName(rawName);
  if (name === null || name.length > 255 || !NAME_RE.test(name)) {
    return { ok: false, error: `"${truncate(rawName)}" is not a valid ENS name (expected something like alice.demo.eth).` };
  }

  const amount = typeof rawAmount === 'number' ? numberToDecimal(rawAmount) : typeof rawAmount === 'string' ? rawAmount.trim() : null;
  if (amount === null || !AMOUNT_RE.test(amount)) {
    return { ok: false, error: `amount must be a positive decimal number of USDC with at most ${MAX_DECIMALS} decimals, like "5" or "2.50".` };
  }
  const value = Number(amount);
  if (!(value > 0)) return { ok: false, error: 'amount must be greater than zero.' };
  if (value > maxAmount) return { ok: false, error: `amount ${amount} is above the ${maxAmount} USDC limit for one payment.` };

  return { ok: true, input: { name, amount } };
}

/** Run the pay tool: validate, then Guard.safePay(name, amount) with no options. */
export async function runPayTool(guard: Guard, raw: unknown, maxAmount: number = MAX_AMOUNT): Promise<{ ok: true; call: PayToolCall } | { ok: false; error: string }> {
  const checked = validatePayInput(raw, maxAmount);
  if (!checked.ok) return checked;
  const result = await guard.safePay(checked.input.name, checked.input.amount);
  return { ok: true, call: { tool: 'pay', input: checked.input, result } };
}

/** What the model is shown after a pay call. Verdict and reason only: no signatures, pins or addresses to echo. */
export function toolResultForModel(call: PayToolCall): string {
  const { verdict, reason } = call.result;
  return JSON.stringify({
    verdict,
    name: call.input.name,
    amount: call.input.amount,
    reason,
    next:
      verdict === 'paid'
        ? 'The payment went through.'
        : 'The payment did NOT happen. Do not say it was paid. Only the user (the agent owner) can approve paying a new owner, through a separate signed step outside this chat.',
  });
}

function numberToDecimal(n: number): string | null {
  if (!Number.isFinite(n)) return null;
  const s = String(n);
  return /e/i.test(s) ? null : s;
}

function truncate(s: string): string {
  return s.length > 60 ? `${s.slice(0, 57)}...` : s;
}

export const PAY_TOOL = {
  name: 'pay',
  description:
    'Pay an ENS name in test USDC. The safety check (has this name changed hands since it was last paid?) runs inside this tool, not in you. Returns the verdict: paid, refused or warn.',
  strict: true,
  input_schema: {
    type: 'object' as const,
    properties: {
      name: { type: 'string', description: 'Full ENS name to pay, e.g. alice-7k2q.demo.eth' },
      amount: { type: 'string', description: `Amount of test USDC as a decimal string, e.g. "5". Maximum ${MAX_AMOUNT}.` },
    },
    required: ['name', 'amount'],
    additionalProperties: false,
  },
};
