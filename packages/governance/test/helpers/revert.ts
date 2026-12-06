import { decodeErrorResult, type Abi, type Hex } from 'viem';

/** Find raw revert data anywhere in an error's cause chain (Hardhat nests it as `data`). */
function findRevertData(e: unknown, depth = 0): Hex | undefined {
  if (!e || typeof e !== 'object' || depth > 10) return undefined;
  const data = (e as { data?: unknown }).data;
  if (typeof data === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(data)) return data as Hex;
  if (data && typeof data === 'object') {
    const inner = findRevertData(data, depth + 1);
    if (inner) return inner;
  }
  return findRevertData((e as { cause?: unknown }).cause, depth + 1);
}

/** Await `p`, expect it to revert, and decode the custom error against `abi`. */
export async function expectRevert(p: Promise<unknown>, abi: Abi): Promise<{ name: string; args: readonly unknown[] }> {
  try {
    await p;
  } catch (e) {
    const data = findRevertData(e);
    if (!data) throw e;
    const decoded = decodeErrorResult({ abi, data });
    return { name: decoded.errorName, args: decoded.args ?? [] };
  }
  throw new Error('expected a revert');
}
