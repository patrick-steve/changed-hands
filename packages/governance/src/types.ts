import type { Account, Chain, Hex, PublicClient, Transport, WalletClient } from 'viem';

/**
 * Structural copy of `@changed-hands/core`'s PayOutcome / Payer (PRD §5), so this package does not
 * depend on an unmerged branch. Replace with `import type { Payer, PayOutcome } from '@changed-hands/core'`
 * once core is on main; the shapes are identical.
 */
export interface PayOutcome {
  status: 'allowed' | 'rejected';
  txHash: Hex;
  account: Hex;
  /** The governed account's verdict, verbatim: "COMPLETED", or the decoded revert (e.g. "NotPinned"). */
  reason?: string;
}

export interface Payer {
  pay(to: Hex, amount: string): Promise<PayOutcome>;
  /** Add the pinned owner's address to the allowlist. */
  allow(to: Hex): Promise<{ txHash?: Hex }>;
  /** Whether `to` is on the allowlist right now (a pay to it would really move funds). */
  isAllowed(to: Hex): Promise<boolean>;
}

/** A wallet client with a concrete local account (private-key signer). */
export type SignerWallet = WalletClient<Transport, Chain, Account>;

export interface GovernanceClients {
  publicClient: PublicClient;
  /** Human owner key: Bloxchain OWNER of the account, owner of PayeeGate. Signs policy, never payments. */
  owner: SignerWallet;
  /** Agent key: the account's BROADCASTER, plus the narrow custom role that may sign `PayeeGate.pay` only. */
  agent: SignerWallet;
}

/** Where the governed setup lives on-chain (`deployments/sepolia-governance.json`). */
export interface GovernanceDeployment {
  chainId: number;
  /** The Bloxchain BasicAccount (clone minted through the official BasicFactory). */
  account: Hex;
  /** PayeeGate: the only target the account may call for payments. */
  gate: Hex;
  /** ERC-20 the account pays in (Sepolia MockUSDC). */
  token: Hex;
  owner: Hex;
  agent: Hex;
  /** Hash of the custom Bloxchain role that holds the agent's signing grant. */
  agentRole: Hex;
  txs: Record<string, Hex>;
}
