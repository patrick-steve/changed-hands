import { readInnerOutcomes, txStatusName } from '@bloxchain/sdk';
import { decodeErrorResult, encodeAbiParameters, getAddress, parseAbiParameters, parseUnits, type Address, type Hex } from 'viem';
import { PAY_OPERATION, PAY_SELECTOR, operationType, submitMetaTx } from './bloxchain';
import { payeeGateAbi } from './generated/payeeGate';
import type { GovernanceClients, PayOutcome, Payer } from './types';

export interface GovernedPayerConfig extends GovernanceClients {
  /** The Bloxchain BasicAccount that holds the funds. */
  account: Address;
  /** PayeeGate, the only payment target the account has whitelisted. */
  gate: Address;
  /** ERC-20 to pay in (Sepolia MockUSDC). */
  token: Address;
  /** Token decimals for parsing `amount` strings. Default 6 (USDC). */
  decimals?: number;
  /** Gas the account forwards to `PayeeGate.pay`. Default 500k, generous for Glamsterdam pricing. */
  payGasLimit?: bigint;
}

export interface GovernedPayOutcome extends PayOutcome {
  /** Bloxchain ledger id of the recorded request (readable via `getTransaction(txId)`). */
  bloxTxId?: bigint;
}

export interface GovernedPayer extends Payer {
  pay(to: Hex, amount: string): Promise<GovernedPayOutcome>;
}

/** Decode a FAILED record's returndata: PayeeGate errors first, then the SDK's own decoding. */
function failureReason(result: Hex | undefined, sdkName: string | undefined): string {
  if (result && result.length >= 10) {
    try {
      return decodeErrorResult({ abi: payeeGateAbi, data: result }).errorName;
    } catch {
      /* not a PayeeGate error */
    }
  }
  return sdkName ?? (result && result !== '0x' ? 'INNER_REVERT' : 'INNER_REVERT_NO_DATA');
}

/**
 * Payer backed by a Bloxchain governed account.
 *
 * - `allow(to)`: the OWNER pins `to` on PayeeGate (direct owner call, no timelock). The whitelist is the pin.
 * - `pay(to, amount)`: the AGENT signs and broadcasts a request-and-approve meta-transaction asking the
 *   account to execute `PayeeGate.pay(token, to, amount)`. The account checks the agent's grant and the
 *   whitelisted target, then calls the gate. A pinned payee gives a COMPLETED record (`allowed`); an
 *   unpinned one reverts `NotPinned(to)` inside the call, the account records FAILED, and the mined
 *   transaction is the on-chain `rejected`.
 */
export function createGovernedPayer(config: GovernedPayerConfig): GovernedPayer {
  const { publicClient, owner, agent, account, gate, token } = config;
  const decimals = config.decimals ?? 6;
  const payGasLimit = config.payGasLimit ?? 500_000n;

  const isAllowed = (to: Hex) =>
    publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'pinned', args: [getAddress(to)] });

  return {
    isAllowed,

    async allow(to) {
      const payee = getAddress(to);
      if (await isAllowed(payee)) return {};
      const hash = await owner.writeContract({
        address: gate,
        abi: payeeGateAbi,
        functionName: 'setPinned',
        args: [payee, true],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new Error(`setPinned(${payee}) reverted in ${hash}`);
      return { txHash: hash };
    },

    async pay(to, amount) {
      const payee = getAddress(to);
      const value = parseUnits(amount, decimals);
      if (value <= 0n) throw new Error(`amount must be positive, got "${amount}"`);

      const { hash, receipt } = await submitMetaTx({
        publicClient,
        account,
        kind: 'execution',
        signer: agent,
        broadcaster: agent,
        target: gate,
        executionSelector: PAY_SELECTOR,
        executionParams: encodeAbiParameters(parseAbiParameters('address, address, uint256'), [token, payee, value]),
        operationType: operationType(PAY_OPERATION),
        gasLimit: payGasLimit,
      });
      if (receipt.status !== 'success') throw new Error(`governed pay transaction reverted: ${hash}`);

      const outcome = readInnerOutcomes(receipt, { address: account, abi: payeeGateAbi }).find(
        (o) => o.functionHash.toLowerCase() === PAY_SELECTOR.toLowerCase(),
      );
      if (!outcome) throw new Error(`no Bloxchain record for pay in ${hash}`);

      const statusName = txStatusName(outcome.status);
      if (statusName === 'COMPLETED') {
        return { status: 'allowed', reason: 'COMPLETED', txHash: hash, account, bloxTxId: outcome.txId };
      }
      return {
        status: 'rejected',
        reason: statusName === 'FAILED' ? failureReason(outcome.result, outcome.failure?.errorName) : statusName,
        txHash: hash,
        account,
        bloxTxId: outcome.txId,
      };
    },
  };
}
