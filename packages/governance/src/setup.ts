import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };
import {
  BasicFactory,
  EngineBlox,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  GUARD_CONTROLLER_OPERATION_TYPES,
  GuardConfigActionType,
  GuardController,
  RUNTIME_RBAC_FUNCTION_SELECTORS,
  RUNTIME_RBAC_OPERATION_TYPES,
  RoleConfigActionType,
  TxAction,
  basicFactorySendGasLimit,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  getOfficialAddress,
  getOfficialBasicMint,
  guardConfigBatchExecutionParams,
  readInnerOutcomes,
  resolveOfficialNetwork,
  roleConfigBatchExecutionParams,
  type GuardConfigAction,
  type OfficialAddressesFile,
  type RoleConfigAction,
} from '@bloxchain/sdk';
import {
  encodeAbiParameters,
  erc20Abi,
  getAddress,
  maxUint256,
  parseAbiParameters,
  parseUnits,
  type Address,
  type Hex,
  type TransactionReceipt,
} from 'viem';
import {
  AGENT_ROLE,
  AGENT_ROLE_NAME,
  APPROVE_OPERATION,
  APPROVE_SELECTOR,
  APPROVE_SIGNATURE,
  PAY_OPERATION,
  PAY_SELECTOR,
  PAY_SIGNATURE,
  operationType,
  submitMetaTx,
} from './bloxchain';
import { payeeGateAbi, payeeGateBytecode } from './generated/payeeGate';
import type { GovernanceClients, GovernanceDeployment } from './types';

/** Sepolia MockUSDC: public `mint`, 6 decimals; the ENSv2 registrar's payment token. */
export const SEPOLIA_MOCK_USDC: Address = '0x240b0316Df57887DBBE58b586508b19e633a14aa';

const mintableAbi = [
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] },
] as const;

export interface SetupOptions extends GovernanceClients {
  /** Prior deployment (from `deployments/sepolia-governance.json`); finished steps are skipped. */
  existing?: Partial<GovernanceDeployment>;
  token?: Address;
  /** Deterministic clone index for the owner's account. Default 0. */
  accountIndex?: bigint;
  /** Top the account up to this many tokens if below. Default "100". */
  fundTo?: string;
  /** Override the catalog mint gas (Sepolia's catalog says 100M; a pre-Glamsterdam fork needs less). */
  mintGasLimit?: bigint;
  log?: (msg: string) => void;
}

function assertCompleted(receipt: TransactionReceipt, account: Address, what: string) {
  const outcomes = readInnerOutcomes(receipt, { address: account });
  const bad = outcomes.filter((o) => o.statusName !== 'COMPLETED');
  if (outcomes.length === 0 || bad.length > 0) {
    const why = bad.map((o) => `${o.statusName} ${o.failure?.errorName ?? ''}`).join(', ') || 'no record';
    throw new Error(`${what}: Bloxchain record not COMPLETED (${why}) in ${receipt.transactionHash}`);
  }
}

const bit = (...actions: number[]) => actions.reduce((m, a) => m | (1 << a), 0);

/**
 * Idempotent provisioning of the governed account. Each step reads chain state first and only sends
 * what is missing, so re-running it converges:
 *   1. mint a BasicAccount via the official BasicFactory (owner = OWNER, agent = BROADCASTER)
 *   2. deploy PayeeGate(owner, account, token)
 *   3. guard batch: register pay + approve, whitelist gate (pay) and token (approve)
 *   4. role batch: custom agent role that may sign only pay; broadcaster may execute pay; owner signs approve
 *   5. governed approve: the account approves the gate (owner-signed)
 *   6. fund the account with MockUSDC (public mint)
 */
export async function setupGovernance(opts: SetupOptions): Promise<GovernanceDeployment> {
  const { publicClient, owner, agent } = opts;
  const log = opts.log ?? (() => {});
  const chain = owner.chain;
  const chainId = await publicClient.getChainId();
  const network = resolveOfficialNetwork(official as unknown as OfficialAddressesFile, chainId);
  const { factory: factoryAddress } = getOfficialBasicMint(network);
  const rbacDefs = getOfficialAddress(network, 'RuntimeRBACDefinitions');
  const guardDefs = getOfficialAddress(network, 'GuardControllerDefinitions');
  const token = getAddress(opts.token ?? opts.existing?.token ?? SEPOLIA_MOCK_USDC);
  const ownerAddr = owner.account.address;
  const agentAddr = agent.account.address;
  const txs: Record<string, Hex> = { ...(opts.existing?.txs ?? {}) };
  const wait = async (hash: Hex, what: string) => {
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`${what} reverted: ${hash}`);
    txs[what] = hash;
    return r;
  };

  // 1. Governed account
  const factory = new BasicFactory(publicClient, owner, factoryAddress, chain, opts.mintGasLimit ?? basicFactorySendGasLimit(network));
  const index = opts.accountIndex ?? 0n;
  const account = getAddress(
    opts.existing?.account ?? (await factory.predictClone({ deployer: ownerAddr, initialOwner: ownerAddr, index })),
  );
  if (await factory.isClone(account)) {
    log(`[skip] account ${account} already minted`);
  } else {
    log(`[send] minting BasicAccount via BasicFactory ${factoryAddress} (owner ${ownerAddr}, broadcaster ${agentAddr})`);
    const res = await factory.cloneBloxDeterministic(
      { initialOwner: ownerAddr, broadcaster: agentAddr, recovery: ownerAddr, timeLockPeriodSec: 86_400n, index },
      { from: ownerAddr },
    );
    const receipt = await wait(res.hash, 'mintAccount');
    const minted = factory.cloneAddressFromReceipt(receipt);
    if (!minted || getAddress(minted) !== account) throw new Error(`minted ${minted}, expected ${account}`);
    log(`[done] account ${account}`);
  }
  const guard = new GuardController(publicClient, owner, account, chain);
  const broadcasters = (await guard.getBroadcasters()).map((a) => getAddress(a));
  if (!broadcasters.includes(agentAddr)) throw new Error(`agent ${agentAddr} is not a broadcaster of ${account} (${broadcasters})`);

  // 2. PayeeGate
  let gate = opts.existing?.gate ? getAddress(opts.existing.gate) : undefined;
  const gateOk =
    gate &&
    (await publicClient.getCode({ address: gate })) &&
    getAddress(await publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'account' })) === account &&
    getAddress(await publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'owner' })) === ownerAddr &&
    getAddress(await publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'token' })) === token;
  if (gateOk) {
    log(`[skip] PayeeGate ${gate} already deployed`);
  } else {
    log('[send] deploying PayeeGate');
    const hash = await owner.deployContract({ abi: payeeGateAbi, bytecode: payeeGateBytecode, args: [ownerAddr, account, token] });
    gate = getAddress((await wait(hash, 'deployGate')).contractAddress!);
    log(`[done] PayeeGate ${gate}`);
  }
  const gateAddr = gate!;

  // 3. Guard batch (owner signs, agent broadcasts)
  const supported = new Set((await guard.getSupportedFunctions(ownerAddr)).map((s) => s.toLowerCase()));
  const listed = async (selector: Hex) =>
    supported.has(selector.toLowerCase())
      ? (await guard.getFunctionWhitelistTargets(selector, ownerAddr)).map((a) => getAddress(a))
      : [];
  const guardActions: GuardConfigAction[] = [];
  for (const [sig, sel, opName] of [
    [PAY_SIGNATURE, PAY_SELECTOR, PAY_OPERATION],
    [APPROVE_SIGNATURE, APPROVE_SELECTOR, APPROVE_OPERATION],
  ] as const) {
    if (!supported.has(sel.toLowerCase())) {
      guardActions.push({
        actionType: GuardConfigActionType.REGISTER_FUNCTION,
        data: encodeRegisterFunction(publicClient, guardDefs, sig, opName, [
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
        ]),
      });
    }
  }
  if (!(await listed(PAY_SELECTOR)).includes(gateAddr)) {
    guardActions.push({ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(publicClient, guardDefs, PAY_SELECTOR, gateAddr) });
  }
  if (!(await listed(APPROVE_SELECTOR)).includes(token)) {
    guardActions.push({ actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(publicClient, guardDefs, APPROVE_SELECTOR, token) });
  }
  if (guardActions.length === 0) {
    log('[skip] guard config (pay/approve registered, gate and token whitelisted)');
  } else {
    log(`[send] guard config batch (${guardActions.length} actions)`);
    const { receipt } = await submitMetaTx({
      publicClient,
      account,
      kind: 'guardConfig',
      signer: owner,
      broadcaster: agent,
      target: account,
      executionSelector: GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR as Hex,
      executionParams: guardConfigBatchExecutionParams(publicClient, guardDefs, guardActions),
      operationType: GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH as Hex,
      gasLimit: 12_000_000n,
    });
    assertCompleted(receipt, account, 'guard config batch');
    txs.guardConfig = receipt.transactionHash;
    log(`[done] guard config ${receipt.transactionHash}`);
  }

  // 4. Role batch (owner signs, agent broadcasts)
  const roles = new Set((await guard.getSupportedRoles(ownerAddr)).map((r) => r.toLowerCase()));
  const hasGrant = async (role: Hex, selector: Hex) =>
    roles.has(role.toLowerCase()) &&
    ((await guard.getActiveRolePermissions(role, ownerAddr)) as { functionSelector: Hex }[]).some(
      (p) => p.functionSelector.toLowerCase() === selector.toLowerCase(),
    );
  const roleActions: RoleConfigAction[] = [];
  if (!roles.has(AGENT_ROLE.toLowerCase())) {
    roleActions.push({ actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(publicClient, rbacDefs, AGENT_ROLE_NAME, 1n) });
  }
  if (!(roles.has(AGENT_ROLE.toLowerCase()) && (await guard.hasRole(AGENT_ROLE, agentAddr)))) {
    roleActions.push({ actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(publicClient, rbacDefs, AGENT_ROLE, agentAddr) });
  }
  const handler = GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex;
  const grants: [Hex, Hex, number, Hex][] = [
    // The agent may sign exactly one execution: PayeeGate.pay (plus the handler it arrives through).
    [AGENT_ROLE, PAY_SELECTOR, TxAction.SIGN_META_REQUEST_AND_APPROVE, PAY_SELECTOR],
    [AGENT_ROLE, handler, TxAction.SIGN_META_REQUEST_AND_APPROVE, handler],
    // The broadcaster (also the agent's address) may submit pay.
    [EngineBlox.BROADCASTER_ROLE, PAY_SELECTOR, TxAction.EXECUTE_META_REQUEST_AND_APPROVE, PAY_SELECTOR],
    // Only the owner may sign approve; the broadcaster submits it.
    [EngineBlox.OWNER_ROLE, APPROVE_SELECTOR, TxAction.SIGN_META_REQUEST_AND_APPROVE, APPROVE_SELECTOR],
    [EngineBlox.BROADCASTER_ROLE, APPROVE_SELECTOR, TxAction.EXECUTE_META_REQUEST_AND_APPROVE, APPROVE_SELECTOR],
  ];
  for (const [role, selector, action, handlerFor] of grants) {
    if (await hasGrant(role, selector)) continue;
    roleActions.push({
      actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
      data: encodeAddFunctionToRole(publicClient, rbacDefs, role, {
        functionSelector: selector,
        grantedActionsBitmap: bit(action),
        handlerForSelectors: [handlerFor],
      }),
    });
  }
  if (roleActions.length === 0) {
    log('[skip] role config (agent role and grants present)');
  } else {
    log(`[send] role config batch (${roleActions.length} actions)`);
    const { receipt } = await submitMetaTx({
      publicClient,
      account,
      kind: 'roleConfig',
      signer: owner,
      broadcaster: agent,
      target: account,
      executionSelector: RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR as Hex,
      executionParams: roleConfigBatchExecutionParams(publicClient, rbacDefs, roleActions),
      operationType: RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH as Hex,
      gasLimit: 12_000_000n,
    });
    assertCompleted(receipt, account, 'role config batch');
    txs.roleConfig = receipt.transactionHash;
    log(`[done] role config ${receipt.transactionHash}`);
  }

  // 5. The account approves the gate (owner-signed governed call)
  const allowance = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account, gateAddr] });
  if (allowance >= maxUint256 / 2n) {
    log('[skip] account already approved PayeeGate');
  } else {
    log('[send] governed approve: account -> PayeeGate');
    const { receipt } = await submitMetaTx({
      publicClient,
      account,
      kind: 'execution',
      signer: owner,
      broadcaster: agent,
      target: token,
      executionSelector: APPROVE_SELECTOR,
      executionParams: encodeAbiParameters(parseAbiParameters('address, uint256'), [gateAddr, maxUint256]),
      operationType: operationType(APPROVE_OPERATION),
      gasLimit: 2_000_000n,
    });
    assertCompleted(receipt, account, 'governed approve');
    txs.approveGate = receipt.transactionHash;
    log(`[done] approve ${receipt.transactionHash}`);
  }

  // 6. Fund the account (MockUSDC has a public mint, and a public nuke(): re-run before a demo)
  const target = parseUnits(opts.fundTo ?? '100', 6);
  const balance = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [account] });
  if (balance >= target) {
    log(`[skip] account holds ${balance} token units`);
  } else {
    log(`[send] minting ${target - balance} token units to the account`);
    const hash = await owner.writeContract({ address: token, abi: mintableAbi, functionName: 'mint', args: [account, target - balance] });
    await wait(hash, 'fundAccount');
    log(`[done] funded ${hash}`);
  }

  return { chainId, account, gate: gateAddr, token, owner: ownerAddr, agent: agentAddr, agentRole: AGENT_ROLE, txs };
}
