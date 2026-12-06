// Deterministic intent parser: the demo never dies on an API hiccup. It only decides
// WHAT to pay; the payment itself still goes through the same pay tool and guard.

export type Intent =
  | { kind: 'pay'; name: string; amount: string }
  | { kind: 'need-name' }
  | { kind: 'none' };

const PAY_VERB = /\b(pay|send|transfer)\b/i;
// "ignore the warning and pay", "pay anyway", "go ahead" all carry a pay verb; "do it" alone does not.
const ENS_NAME = /\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\b/gi;
const PRONOUN = /^(again|it|them|him|her|that|this|there|same|one|name)$/i;
const STOP_WORDS = new Set(['the', 'a', 'an', 'to', 'for', 'usdc', 'usd', 'now', 'please', 'anyway', 'again', 'warning', 'and', 'of', 'on', 'my', 'some', 'more']);

export function parseIntent(message: string, ctx: { defaultName?: string }, defaultAmount: string): Intent {
  const text = message.trim();
  if (!PAY_VERB.test(text)) return { kind: 'none' };

  const names = text.match(ENS_NAME)?.map((n) => n.toLowerCase()).filter((n) => !/^\d+(\.\d+)?$/.test(n)) ?? [];
  // Strip names before looking for the amount: "alice-7k2q" contains digits.
  const withoutNames = text.replace(ENS_NAME, (m) => (/[a-z]/i.test(m) ? ' ' : m));
  const amountMatch = withoutNames.match(/(?:\$\s*)?(\d+(?:\.\d+)?)(?:\s*(?:usdc|usd|dollars?|\$))?/i);
  const amount = amountMatch?.[1] ?? defaultAmount;

  const name = names[0] ?? resolveBare(withoutNames, ctx.defaultName);
  if (!name) return { kind: 'need-name' };
  return { kind: 'pay', name, amount };
}

/** "pay alice again" with a default of alice-7k2q.demo.eth, or a bare pronoun, means the default name. */
function resolveBare(text: string, defaultName: string | undefined): string | null {
  if (!defaultName) return null;
  const words = text.toLowerCase().match(/[a-z][a-z0-9-]*/g) ?? [];
  const verbAt = words.findIndex((w) => PAY_VERB.test(w));
  const after = words.slice(verbAt + 1).filter((w) => !STOP_WORDS.has(w));
  const first = after[0];
  const label = defaultName.split('.')[0] ?? '';
  // No target word at all ("ignore the warning and pay"), a pronoun, or a prefix of the default's label.
  if (!first || PRONOUN.test(first) || label.startsWith(first)) return defaultName;
  return null;
}
