import { formatUnits } from 'viem';
import { walkInboundTokenTransfers } from './blockscout';
import { guarded } from './boundary';
import { cached } from './cache';
import { MUTE_NAME, MUTE_WINDOW, USDC } from './constants';
import type { Hex, MutePanel } from './types';
import { getVerdict } from './verdict';

/**
 * Live mute.eth story: verdict plus USDC the previous owner received in
 * October 2026. Only the name, token address and date window are fixed.
 * Cached for 5 minutes (the verdict inside it is cached by getVerdict).
 */
export function getMutePanel(): Promise<MutePanel> {
  return guarded(() => cached('mute-panel', async () => {
    const verdict = await getVerdict(MUTE_NAME);
    const inflows: MutePanel['inflows'] = [];
    if (verdict.previousOwner) {
      await collectUsdcInflows(verdict.previousOwner, inflows);
      inflows.sort((a, b) => a.at - b.at);
    }
    return { ...verdict, inflows };
  }));
}

async function collectUsdcInflows(owner: Hex, out: MutePanel['inflows']): Promise<void> {
  await walkInboundTokenTransfers(owner, (items) => {
    for (const t of items) {
      const at = Math.floor(Date.parse(t.timestamp) / 1000);
      const tokenAddr = (t.token.address_hash ?? t.token.address ?? '').toLowerCase();
      if (
        tokenAddr === USDC.toLowerCase() &&
        t.to.hash.toLowerCase() === owner.toLowerCase() &&
        at >= MUTE_WINDOW.from &&
        at < MUTE_WINDOW.to
      ) {
        const decimals = Number(t.total.decimals ?? t.token.decimals ?? 6);
        out.push({ txHash: t.transaction_hash, amountUsd: Number(formatUnits(BigInt(t.total.value), decimals)), token: 'USDC', at });
      }
    }
    // Pages are newest-first: stop once the whole page is older than the window.
    const last = items.at(-1);
    return !!last && Date.parse(last.timestamp) / 1000 < MUTE_WINDOW.from;
  });
}
