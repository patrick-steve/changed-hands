// SafePayResult carries bigints (ENS versions), and JSON.stringify throws on bigint.
// The API route must send results through toApiJson, which returns plain JSON data.

/** A bigint as a JSON number when it is a safe integer (matches API.md `version: number`), else a decimal string. */
function bigintToJson(n: bigint): number | string {
  return n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString();
}

/**
 * Deep-copy `value` into JSON-safe data: bigints become numbers (or strings beyond 2^53),
 * undefined fields are dropped, everything else is kept. Use it on SafePayResult and on the
 * whole agent result before `JSON.stringify` / `NextResponse.json`.
 */
export function toApiJson<T>(value: T): unknown {
  if (typeof value === 'bigint') return bigintToJson(value);
  if (Array.isArray(value)) return value.map((v) => toApiJson(v));
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = toApiJson(v);
    }
    return out;
  }
  return value;
}
