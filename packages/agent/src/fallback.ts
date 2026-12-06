// Deterministic intent parser: the demo never dies on an API hiccup. It only decides
// WHAT to pay; the payment itself still goes through the same pay tool and guard.
// It is conservative: anything that is not a plain instruction to pay returns "none".

export type Intent =
  | { kind: 'pay'; name: string; amount: string }
  | { kind: 'need-name' }
  | { kind: 'none' };

const PAY_VERB = /\b(pay|send|transfer)\b/gi;
const ENS_NAME = /\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+\b/gi;
const PRONOUN = /^(again|it|them|him|her|that|this|there|same|one|name)$/i;
const STOP_WORDS = new Set(['the', 'a', 'an', 'to', 'for', 'usdc', 'usd', 'now', 'please', 'anyway', 'again', 'warning', 'and', 'of', 'on', 'my', 'some', 'more']);
// A negation, hypothetical, retraction or alternative ANYWHERE in the message means this is not a plain instruction to pay.
const NEGATION = /\b(don'?t|dont|do not|does not|doesn'?t|did not|didn'?t|never|not|no|won'?t|wouldn'?t|shouldn'?t|should not|can'?t|cannot|can not|stop|without|if|whether|what|how|why|when|would|should|might|later|actually|or|unless|but|wait|instead)\b/i;
// Quoted text is someone else's words; a single quote only counts when it opens a word ("don't" is fine).
const QUOTED = /["“”`]|(?:^|[\s(])['‘]/;

const PLAIN_DECIMAL = /^\d+(?:\.\d{1,6})?$/;

export function parseIntent(message: string, ctx: { defaultName?: string }, defaultAmount: string): Intent {
  // A curly apostrophe inside a word ("don\u2019t") is an apostrophe, not a quote.
  const text = message.trim().replace(/(?<=\w)\u2019(?=\w)/g, "'");
  if (text.includes('?') || QUOTED.test(text) || NEGATION.test(text)) return { kind: 'none' };

  const verbs = [...text.matchAll(PAY_VERB)];
  const last = verbs[verbs.length - 1];
  if (!last || last.index === undefined) return { kind: 'none' };

  const after = text.slice(last.index + last[0].length);
  const names = (after.match(ENS_NAME) ?? []).map((n) => n.toLowerCase()).filter((n) => /[a-z]/.test(n));
  // Strip names before looking for the amount: "alice-7k2q" contains digits.
  const withoutNames = after.replace(ENS_NAME, (m) => (/[a-z]/i.test(m) ? ' ' : m));

  // The whole token that holds a digit ("1,000", "$1e3", "5usdc"), not just its first digits.
  let amount = defaultAmount;
  const token = withoutNames.match(/\S*\d\S*/)?.[0];
  if (token !== undefined) {
    const cleaned = token.replace(/^\$/, '').replace(/(?:usdc|usd)?[.,;!]*$/i, '');
    if (!PLAIN_DECIMAL.test(cleaned)) return { kind: 'none' }; // ambiguous amount: never guess
    amount = cleaned;
  }

  const name = names[0] ?? resolveBare(withoutNames, ctx.defaultName);
  if (!name) return { kind: 'need-name' };
  return { kind: 'pay', name, amount };
}

/** "pay alice again" with a default of alice-7k2q.demo.eth, or a bare pronoun, means the default name. */
function resolveBare(afterVerb: string, defaultName: string | undefined): string | null {
  if (!defaultName) return null;
  const words = afterVerb.toLowerCase().match(/[a-z][a-z0-9-]*/g) ?? [];
  const first = words.filter((w) => !STOP_WORDS.has(w))[0];
  const label = defaultName.split('.')[0] ?? '';
  // No target word at all ("ignore the warning and pay"), a pronoun, or a prefix of the default's label.
  if (!first || PRONOUN.test(first) || label.startsWith(first)) return defaultName;
  return null;
}
