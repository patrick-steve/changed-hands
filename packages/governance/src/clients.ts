import { createPublicClient, createWalletClient, http, type Chain, type Hex, type PublicClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import type { GovernanceClients, SignerWallet } from './types';

export interface ClientKeys {
  rpcUrl: string;
  /** Human owner (Bloxchain OWNER, PayeeGate owner). DEPLOYER_PRIVATE_KEY in .env. */
  ownerKey: Hex;
  /** Agent (BROADCASTER + custom pay-signing role). AGENT_PRIVATE_KEY in .env. */
  agentKey: Hex;
  chain?: Chain;
}

/** Build the public client plus owner and agent wallets from raw keys (server-side only). */
export function governanceClients({ rpcUrl, ownerKey, agentKey, chain = sepolia }: ClientKeys): GovernanceClients {
  const transport = http(rpcUrl);
  const publicClient = createPublicClient({ chain, transport }) as PublicClient;
  const wallet = (key: Hex) => createWalletClient({ account: privateKeyToAccount(key), chain, transport }) as SignerWallet;
  return { publicClient, owner: wallet(ownerKey), agent: wallet(agentKey) };
}
