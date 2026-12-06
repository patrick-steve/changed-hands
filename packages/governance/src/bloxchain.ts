import {
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  GuardController,
  MetaTransactionSigner,
  RUNTIME_RBAC_FUNCTION_SELECTORS,
  RuntimeRBAC,
  TxAction,
  type MetaTransaction,
} from '@bloxchain/sdk';
import { keccak256, toBytes, toFunctionSelector, type Address, type Hex, type PublicClient, type TransactionReceipt } from 'viem';
import type { SignerWallet } from './types';

/** The one function the agent may have the account execute. */
export const PAY_SIGNATURE = 'pay(address,address,uint256)';
export const PAY_SELECTOR = toFunctionSelector(PAY_SIGNATURE);
export const PAY_OPERATION = 'PAYEE_GATE_PAY';

/** ERC-20 approve, owner-only: lets the account approve PayeeGate once. */
export const APPROVE_SIGNATURE = 'approve(address,uint256)';
export const APPROVE_SELECTOR = toFunctionSelector(APPROVE_SIGNATURE);
export const APPROVE_OPERATION = 'ERC20_APPROVE';

/** Custom Bloxchain role for the agent. Bloxchain has no native "agent" role; this is RuntimeRBAC. */
export const AGENT_ROLE_NAME = 'CHANGED_HANDS_AGENT';
export const AGENT_ROLE = keccak256(toBytes(AGENT_ROLE_NAME));

export const operationType = (name: string): Hex => keccak256(toBytes(name));

/** Which account entrypoint carries the meta-transaction. */
export type MetaTxKind = 'execution' | 'guardConfig' | 'roleConfig';

const HANDLER: Record<MetaTxKind, Hex> = {
  execution: GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex,
  guardConfig: GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR as Hex,
  roleConfig: RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR as Hex,
};

export interface MetaTxRequest {
  publicClient: PublicClient;
  account: Address;
  kind: MetaTxKind;
  /** Signs the EIP-712 intent (needs a SIGN_META_REQUEST_AND_APPROVE grant). */
  signer: SignerWallet;
  /** Submits it and pays gas (needs EXECUTE_META_REQUEST_AND_APPROVE). */
  broadcaster: SignerWallet;
  target: Address;
  executionSelector: Hex;
  /** ABI-encoded arguments, without the selector. */
  executionParams: Hex;
  operationType: Hex;
  /** Gas the account forwards to the target call. */
  gasLimit: bigint;
  /** Outer gas on top of `gasLimit` (signature check, record, events). Default 2M. */
  overheadGas?: bigint;
}

/**
 * Outer-call budget beyond the inner gasLimit. ~300k is used on a pre-Glamsterdam EVM; Sepolia's
 * Glamsterdam repricing costs several times more for new storage, so leave generous headroom.
 * Unused gas is not charged.
 */
export const DEFAULT_OVERHEAD_GAS = 2_000_000n;

export interface MetaTxResult {
  hash: Hex;
  receipt: TransactionReceipt;
}

/**
 * Bloxchain's one-signature, no-timelock path: `signer` signs a request-and-approve meta-transaction,
 * `broadcaster` submits it. The account checks the signer's and the broadcaster's grants, the target
 * whitelist, then calls the target and records COMPLETED or FAILED.
 *
 * The outer gas is sent explicitly as (inner gasLimit + overhead), never estimated. An inner failure
 * does not revert the outer transaction, so an estimate can pick a limit that starves the inner call
 * and mines a FAILED record for the wrong reason.
 */
export async function submitMetaTx(req: MetaTxRequest): Promise<MetaTxResult> {
  const { publicClient, account, kind, signer, broadcaster } = req;
  const chain = signer.chain;
  const asSigner = new GuardController(publicClient, signer, account, chain);
  const params = await asSigner.createMetaTxParams(
    account,
    HANDLER[kind],
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    3600n,
    0n,
    signer.account.address,
  );
  const unsigned = await asSigner.generateUnsignedMetaTransactionForNew(
    signer.account.address,
    req.target,
    0n,
    req.gasLimit,
    req.operationType,
    req.executionSelector,
    req.executionParams,
    params,
  );
  const signed: MetaTransaction = await new MetaTransactionSigner(publicClient, signer, account, chain).signMetaTransactionWithWallet(
    unsigned,
  );

  const options = { from: broadcaster.account.address, gas: req.gasLimit + (req.overheadGas ?? DEFAULT_OVERHEAD_GAS) };

  // The SDK pre-simulates (strict). A payee rejection does not revert the outer call, so it still broadcasts;
  // a real misconfiguration (unlisted target, missing grant) throws here instead of burning gas.
  const result =
    kind === 'roleConfig'
      ? await new RuntimeRBAC(publicClient, broadcaster, account, chain).roleConfigBatchRequestAndApprove(signed, options)
      : kind === 'guardConfig'
        ? await new GuardController(publicClient, broadcaster, account, chain).guardConfigBatchRequestAndApprove(signed, options)
        : await new GuardController(publicClient, broadcaster, account, chain).requestAndApproveExecution(signed, options);

  const receipt = await publicClient.waitForTransactionReceipt({ hash: result.hash });
  return { hash: result.hash, receipt };
}
