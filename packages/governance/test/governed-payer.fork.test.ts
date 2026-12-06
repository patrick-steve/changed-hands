import { GuardController, txStatusName } from '@bloxchain/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicClient, encodeAbiParameters, erc20Abi, getAddress, http, keccak256, maxUint256, parseAbiParameters, toBytes, type Hex } from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import {
  APPROVE_SELECTOR,
  GovernedPaymentFailedError,
  PAY_SELECTOR,
  createGovernedPayer,
  setupGovernance,
  submitMetaTx,
  payeeGateAbi,
  type GovernanceDeployment,
} from '../src';
import { hardhatChain, type TestChain, type TestWallet } from './helpers/chain';
import { startRpcCache } from './helpers/rpc-cache';

/**
 * Real Bloxchain on a Hardhat in-process fork of Sepolia: the official BasicFactory mints a real
 * BasicAccount clone (EngineBlox + definition libraries as deployed), then the agent pays through it.
 * Run with FORK=1 (`pnpm test:fork`). Needs network access to SEPOLIA_RPC_URL.
 */
const FORK = process.env.FORK === '1';
const RPC = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';

describe.skipIf(!FORK)('governed payer on a Sepolia fork (real Bloxchain factory)', () => {
  let chain: TestChain;
  let rpcCache: Awaited<ReturnType<typeof startRpcCache>>;
  let owner: TestWallet, agent: TestWallet;
  let deployment: GovernanceDeployment;
  let payer: ReturnType<typeof createGovernedPayer>;
  const alice = privateKeyToAccount(generatePrivateKey()).address; // pinned payee
  const bob = privateKeyToAccount(generatePrivateKey()).address; // never pinned (the "changed hands" owner)
  const log = (m: string) => console.log(`    ${m}`);

  const balanceOf = (who: Hex) =>
    chain.publicClient.readContract({ address: deployment.token, abi: erc20Abi, functionName: 'balanceOf', args: [who] });

  beforeAll(async () => {
    // publicnode keeps ~10k blocks of state, so a hard-coded block rots within a day.
    // Pin one block for the whole run: FORK_BLOCK if given, else head - 16.
    const head = await createPublicClient({ chain: sepolia, transport: http(RPC) }).getBlockNumber();
    const block = process.env.FORK_BLOCK ? BigInt(process.env.FORK_BLOCK) : head - 16n;
    rpcCache = await startRpcCache(RPC, `cache/fork-rpc/${block}.jsonl`);
    chain = await hardhatChain();
    await chain.fork(rpcCache.url, block);
    log(`forked Sepolia at block ${block} via ${new URL(RPC).host} (memoized)`);
    owner = await chain.wallet();
    agent = await chain.wallet();
    deployment = await setupGovernance({ publicClient: chain.publicClient, owner, agent, log });
    payer = createGovernedPayer({
      publicClient: chain.publicClient,
      owner,
      agent,
      account: deployment.account,
      gate: deployment.gate,
    });
  });

  afterAll(async () => {
    if (!rpcCache) return;
    const { total, hits } = rpcCache.stats();
    log(`fork RPC: ${total} reads, ${hits} served from cache`);
    await rpcCache.close();
  });

  it('provisions a real BasicAccount clone governed by the owner', async () => {
    const guard = new GuardController(chain.publicClient, owner, deployment.account, owner.chain);
    expect(getAddress(await guard.owner())).toBe(owner.account.address);
    expect((await guard.getBroadcasters()).map((a) => getAddress(a))).toContain(agent.account.address);
    expect(await guard.getFunctionWhitelistTargets(PAY_SELECTOR, owner.account.address)).toEqual([deployment.gate]);
    expect(await balanceOf(deployment.account)).toBe(100_000_000n);
    expect(await chain.publicClient.readContract({ address: deployment.gate, abi: payeeGateAbi, functionName: 'token' })).toBe(deployment.token);
  });

  it('re-running setup sends nothing (idempotent)', async () => {
    const before = await chain.publicClient.getBlockNumber();
    const again = await setupGovernance({ publicClient: chain.publicClient, owner, agent, existing: deployment, log });
    expect(await chain.publicClient.getBlockNumber()).toBe(before);
    expect(again.account).toBe(deployment.account);
    expect(again.gate).toBe(deployment.gate);
  });

  it('allow(alice): the owner pins her; isAllowed reflects it', async () => {
    expect(await payer.isAllowed(alice)).toBe(false);
    const { txHash } = await payer.allow(alice);
    expect(txHash).toMatch(/^0x[0-9a-f]{64}$/);
    log(`allow(alice) setPinned tx ${txHash}`);
    expect(await payer.isAllowed(alice)).toBe(true);
    expect(await payer.allow(alice)).toEqual({}); // already pinned: no tx
    expect(await payer.isAllowed(bob)).toBe(false);
  });

  it('pay(alice): ALLOWED, the account records COMPLETED and the tokens move', async () => {
    const res = await payer.pay(alice, '5');
    const receipt = await chain.publicClient.getTransactionReceipt({ hash: res.txHash });
    log(`pay(alice, 5) -> ${res.status}/${res.reason} tx ${res.txHash} block ${receipt.blockNumber} gas ${receipt.gasUsed}`);
    expect(res).toMatchObject({ status: 'allowed', reason: 'COMPLETED', account: deployment.account });
    expect(receipt.status).toBe('success');
    expect(await balanceOf(alice)).toBe(5_000_000n);
    expect(await balanceOf(deployment.account)).toBe(95_000_000n);
  });

  it('pay(bob): REJECTED on-chain, a mined tx whose Bloxchain record is FAILED with NotPinned', async () => {
    const res = await payer.pay(bob, '5');
    const receipt = await chain.publicClient.getTransactionReceipt({ hash: res.txHash });
    log(`pay(bob, 5)   -> ${res.status}/${res.reason} tx ${res.txHash} block ${receipt.blockNumber} gas ${receipt.gasUsed}`);
    expect(res).toMatchObject({ status: 'rejected', reason: 'NotPinned', account: deployment.account });
    // Mined and included: a linkable transaction, not a client-side simulation failure.
    expect(receipt.blockNumber).toBeGreaterThan(0n);
    expect(receipt.status).toBe('success');
    // The account's own ledger records the attempt as FAILED.
    const guard = new GuardController(chain.publicClient, owner, deployment.account, owner.chain);
    const record = await guard.getTransaction(res.bloxTxId!, owner.account.address);
    log(`bloxchain record #${res.bloxTxId}: ${txStatusName(Number(record.status))}, requester ${record.params.requester}`);
    expect(txStatusName(Number(record.status))).toBe('FAILED');
    expect(getAddress(record.params.requester)).toBe(agent.account.address);
    expect(await balanceOf(bob)).toBe(0n);
    expect(await balanceOf(deployment.account)).toBe(95_000_000n);
  });

  /** Await a pay that must throw GovernedPaymentFailedError, and return the error. */
  const failed = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      expect(e).toBeInstanceOf(GovernedPaymentFailedError);
      return e as GovernedPaymentFailedError;
    }
    throw new Error('expected GovernedPaymentFailedError');
  };

  it('overdraft to a PINNED payee is a payment failure, not a governance rejection', async () => {
    // The account holds 95; ask for 1000. The gate allows alice, then the token transfer reverts.
    const err = await failed(payer.pay(alice, '1000'));
    const receipt = await chain.publicClient.getTransactionReceipt({ hash: err.txHash });
    log(`pay(alice, 1000) -> throws ${err.name} ${err.status}/${err.reason} tx ${err.txHash}`);
    expect(receipt.status).toBe('success'); // mined; the account recorded FAILED
    expect(err.status).toBe('FAILED');
    expect(err.reason).toBe('ERC20InsufficientBalance');
    expect(err.account).toBe(deployment.account);
    expect(await balanceOf(deployment.account)).toBe(95_000_000n);
  });

  it('a gas-starved inner call is a payment failure, not a governance rejection', async () => {
    const starved = createGovernedPayer({
      publicClient: chain.publicClient,
      owner,
      agent,
      account: deployment.account,
      gate: deployment.gate,
      payGasLimit: 5_000n,
    });
    const err = await failed(starved.pay(alice, '1'));
    log(`pay(alice, 1) with 5k inner gas -> throws ${err.status}/${err.reason}`);
    expect(err.status).toBe('FAILED');
    expect(err.reason).toBe('INNER_REVERT_NO_DATA');
    expect(await balanceOf(deployment.account)).toBe(95_000_000n);
  });

  it('the agent cannot sign anything but pay: a governed approve signed by the agent is refused', async () => {
    await expect(
      submitMetaTx({
        publicClient: chain.publicClient,
        account: deployment.account,
        kind: 'execution',
        signer: agent,
        broadcaster: agent,
        target: deployment.token,
        executionSelector: APPROVE_SELECTOR,
        executionParams: encodeAbiParameters(parseAbiParameters('address, uint256'), [agent.account.address, maxUint256]),
        operationType: keccak256(toBytes('ERC20_APPROVE')),
        gasLimit: 300_000n,
      }),
    ).rejects.toThrow(/SignerNotAuthorized|NoPermission/);
  });
});
