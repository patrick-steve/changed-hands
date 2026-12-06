// Every landing sentence that depends on an unfinished feature, keyed by build-plan ID
// (product-docs/08-build-plan.md). The Salesman session (-77) trims this at 21:00: set a key's
// `live` to false and every section that reads it falls back or drops the line.
// Nothing on-chain is hard-coded here: tx hashes stay undefined until -a9 supplies real ones.
// Rule (-a9): `live: true` only once -a9 confirms the feature is merged.

import type { Hex } from "@/components/demo/types";

export const CLAIMS = {
  /** The 3-minute demo video, recorded at 22:00. Set url (YouTube, Loom or a .mp4) and the slot appears. */
  VIDEO: {
    url: "https://youtu.be/upqQrQUx_Ho" as string | undefined, // -a9: video up, 7 Dec (2:47)
  },

  /** The governed-account receipts are real Sepolia txs (label "Bloxchain · Sepolia"). On: -a9, 6 Dec. */
  SEPOLIA: {
    live: true,
  },

  /** "Real Sepolia transactions" in the hero note, about the interactive demo: on at -a9's "DEMO LIVE". */
  DEMO_SEPOLIA: {
    live: true, // -a9: DEMO LIVE, 6 Dec
  },

  /**
   * "Use it today" block (-a9): four ways in. Each item shows only once -a9 pings it merged and deployed;
   * the block hides while none is live. All three live on prod: -a9, 7 Dec (URLs confirmed).
   */
  INTEGRATIONS: {
    /** Shareable page per name: /check/<name>. */
    page: { live: true, example: "/check/rate.eth" },
    /** Public, CORS-enabled GET /api/check. */
    api: { live: true, url: "https://soter-roan.vercel.app/api/check?name=rate.eth" },
    /** Remote MCP connector for Claude and other assistants. */
    mcp: { live: true, url: "https://soter-roan.vercel.app/api/mcp" },
    /** Guard.safePay in packages/core (private package: clone the repo, no npm claim). Real today. */
    sdk: { live: true },
  },

  /** "Check any .eth name" box in section 2 (GET /api/check). On at -a9's "LIVE: /api/check" ping (-77). */
  CHECK: {
    live: true,
  },

  /** M3: pins written as ENS records through Enhanced Access Control, revocable. */
  M3: {
    live: true, // -a9: ENS pins merged; record key soter.pins (#35), 6 Dec.
    /** Pass 2 §5: one text record, written through a delegated role scoped to that key. */
    pinsRecord: "soter.pins",
    delegationBefore: "Your agent keeps its pins in one text record, ",
    delegationAfter:
      ", in your own ENS name. The role you delegate can write that one key and nothing else. Revoke it in one transaction and the agent can't pay anyone new.",
    /** Pass 4.1: packages/ens reader checks every ancestor label (reader.ts). */
    parentCheck: "For subnames, every parent is checked too: re-registering the parent trips the guard.",
  },

  /** M4: the agent pays from a Bloxchain governed account; allowed vs rejected on-chain. */
  M4: {
    live: true, // -a9: PayeeGate merged, 6 Dec. Receipts stay tagged Example until real Sepolia hashes exist.
    refusePrimitive: "Bloxchain governed account",
    /** Pass 3.1: the agent's custom role can sign only pay(address,uint256). */
    roleCall: "pay",
    body: "Your agent pays from a Bloxchain governed account that can pay through one rule only: the payee must be pinned. You approve a new payee once. After that, your agent pays them on its own. If the name changes hands, the contract rejects the payment on-chain, and only you can approve the new owner.",
    receipts: {
      // -a9's governance evidence run on Sepolia, 6 Dec (1 MockUSDC each). Both txs succeed; the
      // rejection is recorded on-chain by the account, so the label says rejected, not reverted.
      allowed: {
        amount: "1 MockUSDC",
        payee: "0x…a11c",
        note: "pinned payee",
        detail: "COMPLETED",
        txHash: "0x89e3420553d1c817596007e0fd284f076769dcf5d09f90a2e52cd0a73a24c514" as Hex | undefined,
      },
      rejected: {
        amount: "1 MockUSDC",
        payee: "0x…0b0b",
        note: "not pinned",
        detail: "rejected: NotPinned(0x…0b0b)",
        txHash: "0x9eef429e605d687a7db5f2831936a5cb97bb9eac33b237712f077ac3ffa7106a" as Hex | undefined,
      },
    },
  },

  /** N2: verdict names. Sepolia parent by default (-77, pass 1.2); mainnet string kept, not rendered. */
  N2: {
    live: false,
    target: "sepolia" as "sepolia" | "mainnet",
    publish: {
      sepolia: "Every mainnet re-registration becomes a public ENS record you can look up.",
      mainnet: "Every mainnet re-registration becomes a public ENS name any wallet can look up.",
    },
    /** Shown under Publish only once -a9 confirms the parent name. */
    exampleName: undefined as string | undefined,
    /** What is real without N2 (Pass 2.2): the live mainnet history check (GET /api/check). */
    fallbackTitle: "Look up any name",
    fallback:
      "Type any .eth name and Soter reads its history from mainnet: did it change hands, from whom, and in which transaction.",
    fallbackPrimitive: "mainnet registration history",
  },
} as const;

/**
 * "Built and tested" strip above the closing CTA (-77). Counts from the suites on main, 6 Dec:
 * packages/core vitest (111), packages/agent vitest (98; README #47), packages/governance
 * fork config (19 tests, run with FORK=1). Update here if the numbers move.
 */
export const TESTED = {
  rows: [
    { count: 111, label: "tests", what: "payment guard" },
    { count: 98, label: "tests", what: "agent loop" },
    { count: 19, label: "fork tests", what: "Bloxchain governed account" },
  ],
  caption: "Every guard, chain and agent package went through independent adversarial review before merging.",
} as const;

export function publishLine(): string {
  const n2 = CLAIMS.N2;
  return n2.live ? n2.publish[n2.target] : n2.fallback;
}

/** Step 4's title and the section heading follow N2: no "Publish" until verdict names exist. */
export function publishTitle(): string {
  return CLAIMS.N2.live ? "Publish every case" : CLAIMS.N2.fallbackTitle;
}

export function stepsHeading(): string {
  return CLAIMS.N2.live ? "Pin. Check. Refuse. Publish." : "Pin. Check. Refuse.";
}
