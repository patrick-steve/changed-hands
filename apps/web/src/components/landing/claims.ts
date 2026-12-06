// Every landing sentence that depends on an unfinished feature, keyed by build-plan ID
// (product-docs/08-build-plan.md). The Salesman session (-77) trims this at 21:00: set a key's
// `live` to false and every section that reads it falls back or drops the line.
// Nothing on-chain is hard-coded here: tx hashes stay undefined until -a9 supplies real ones.

import type { Hex } from "@/components/demo/types";

export const CLAIMS = {
  /** M3: pins written as ENS records through Enhanced Access Control, revocable. */
  M3: {
    live: true,
    delegation:
      "Pins are written into your own ENS name by the agent, using a role you delegated with Enhanced Access Control. One transaction revokes it.",
  },

  /** M4: the agent pays from a Bloxchain governed account; allowed vs rejected on-chain. */
  M4: {
    live: true,
    refusePrimitive: "Bloxchain governed account",
    body: "Your agent pays from a Bloxchain governed account. The only payee the account allows is the owner your agent pinned. If the name changes hands, the contract itself rejects the payment, and only you can release it. No single key, not even the agent's, can move funds alone.",
    receipts: {
      allowed: { detail: "COMPLETED", txHash: undefined as Hex | undefined },
      rejected: { detail: "reverted: TargetNotWhitelisted", txHash: undefined as Hex | undefined },
    },
  },

  /** N2: verdict names. Sepolia parent by default (-77, pass 1.2); mainnet string kept, not rendered. */
  N2: {
    live: true,
    target: "sepolia" as "sepolia" | "mainnet",
    publish: {
      sepolia: "Every mainnet re-registration becomes a public ENS record you can look up.",
      mainnet: "Every mainnet re-registration becomes a public ENS name any wallet can look up.",
    },
    /** Shown under Publish only once -a9 confirms the parent name. */
    exampleName: undefined as string | undefined,
    fallback: "Our watcher reads every re-registration on mainnet.",
  },
} as const;

export function publishLine(): string {
  const n2 = CLAIMS.N2;
  return n2.live ? n2.publish[n2.target] : n2.fallback;
}
