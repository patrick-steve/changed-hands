import { beforeAll, describe, expect, it } from 'vitest';
import { getAddress, maxUint256, parseEventLogs, type Hex } from 'viem';
import { payeeGateAbi, payeeGateBytecode } from '../src/generated/payeeGate';
import { testTokenAbi, testTokenBytecode } from '../src/generated/testToken';
import { hardhatChain, type TestChain, type TestWallet } from './helpers/chain';
import { expectRevert } from './helpers/revert';

type Wallet = TestWallet;

describe('PayeeGate (plain Hardhat network)', () => {
  let chain: TestChain;
  let owner: Wallet, account: Wallet, stranger: Wallet;
  let gate: Hex, token: Hex;
  const alice = getAddress('0x000000000000000000000000000000000000a11c');
  const bob = getAddress('0x0000000000000000000000000000000000000b0b');

  beforeAll(async () => {
    chain = await hardhatChain();
    [owner, account, stranger] = [await chain.wallet(), await chain.wallet(), await chain.wallet()];
    const deploy = async (w: Wallet, abi: typeof payeeGateAbi | typeof testTokenAbi, bytecode: Hex, args: readonly Hex[]) => {
      const hash = await w.deployContract({ abi, bytecode, args, chain: w.chain } as never);
      const r = await chain.publicClient.waitForTransactionReceipt({ hash });
      return getAddress(r.contractAddress!);
    };
    token = await deploy(owner, testTokenAbi, testTokenBytecode, []);
    gate = await deploy(owner, payeeGateAbi, payeeGateBytecode, [owner.account.address, account.account.address, token]);
    // The governed account holds the funds and approves the gate once.
    await chain.publicClient.waitForTransactionReceipt({
      hash: await owner.writeContract({ address: token, abi: testTokenAbi, functionName: 'mint', args: [account.account.address, 1_000_000n], chain: owner.chain }),
    });
    await chain.publicClient.waitForTransactionReceipt({
      hash: await account.writeContract({ address: token, abi: testTokenAbi, functionName: 'approve', args: [gate, maxUint256], chain: account.chain }),
    });
  });

  const balance = (who: Hex) =>
    chain.publicClient.readContract({ address: token, abi: testTokenAbi, functionName: 'balanceOf', args: [who] });
  const pinned = (who: Hex) =>
    chain.publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'pinned', args: [who] });

  it('records its owner, governed account and fixed token', async () => {
    expect(await chain.publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'owner' })).toBe(owner.account.address);
    expect(await chain.publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'account' })).toBe(account.account.address);
    expect(await chain.publicClient.readContract({ address: gate, abi: payeeGateAbi, functionName: 'token' })).toBe(token);
  });

  it('only the owner can pin', async () => {
    const r = await expectRevert(
      chain.publicClient.simulateContract({ account: stranger.account, address: gate, abi: payeeGateAbi, functionName: 'setPinned', args: [alice, true] }),
      payeeGateAbi,
    );
    expect(r).toEqual({ name: 'NotOwner', args: [stranger.account.address] });
  });

  it('owner pins a payee and emits PayeePinned', async () => {
    const hash = await owner.writeContract({ address: gate, abi: payeeGateAbi, functionName: 'setPinned', args: [alice, true], chain: owner.chain });
    const receipt = await chain.publicClient.waitForTransactionReceipt({ hash });
    const [log] = parseEventLogs({ abi: payeeGateAbi, logs: receipt.logs, eventName: 'PayeePinned' });
    expect(log?.args).toEqual({ payee: alice, pinned: true });
    expect(await pinned(alice)).toBe(true);
    expect(await pinned(bob)).toBe(false);
  });

  it('only the governed account can pay', async () => {
    const r = await expectRevert(
      chain.publicClient.simulateContract({ account: stranger.account, address: gate, abi: payeeGateAbi, functionName: 'pay', args: [alice, 1n] }),
      payeeGateAbi,
    );
    expect(r).toEqual({ name: 'NotAccount', args: [stranger.account.address] });
  });

  it('pays a pinned payee from the account balance', async () => {
    const hash = await account.writeContract({ address: gate, abi: payeeGateAbi, functionName: 'pay', args: [alice, 250_000n], chain: account.chain });
    const receipt = await chain.publicClient.waitForTransactionReceipt({ hash });
    expect(receipt.status).toBe('success');
    expect(await balance(alice)).toBe(250_000n);
    expect(await balance(account.account.address)).toBe(750_000n);
    const [paid] = parseEventLogs({ abi: payeeGateAbi, logs: receipt.logs, eventName: 'Paid' });
    expect(paid?.args).toEqual({ to: alice, amount: 250_000n });
  });

  it('refuses an unpinned payee with NotPinned(to)', async () => {
    const r = await expectRevert(
      chain.publicClient.simulateContract({ account: account.account, address: gate, abi: payeeGateAbi, functionName: 'pay', args: [bob, 1n] }),
      payeeGateAbi,
    );
    expect(r).toEqual({ name: 'NotPinned', args: [bob] });
  });

  it('unpinning stops payments again', async () => {
    await chain.publicClient.waitForTransactionReceipt({
      hash: await owner.writeContract({ address: gate, abi: payeeGateAbi, functionName: 'setPinned', args: [alice, false], chain: owner.chain }),
    });
    const r = await expectRevert(
      chain.publicClient.simulateContract({ account: account.account, address: gate, abi: payeeGateAbi, functionName: 'pay', args: [alice, 1n] }),
      payeeGateAbi,
    );
    expect(r).toEqual({ name: 'NotPinned', args: [alice] });
  });
});
