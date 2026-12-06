import { beforeAll, describe, expect, it } from 'vitest';
import { getAddress, type Hex } from 'viem';
import { createGovernedPayer, type GovernedPayer } from '../src';
import { payeeGateAbi, payeeGateBytecode } from '../src/generated/payeeGate';
import { hardhatChain, type TestChain, type TestWallet } from './helpers/chain';

/**
 * allow() and isAllowed() touch only PayeeGate (owner-pinned allowlist), so they run on a plain chain.
 * The guard calls isAllowed before a refuse-attempt: an attempt to an already-pinned address would
 * really move funds, so it must see `true` for exactly the pinned addresses.
 */
describe('governed payer allowlist (plain Hardhat network)', () => {
  let chain: TestChain;
  let owner: TestWallet, agent: TestWallet;
  let payer: GovernedPayer;
  let gate: Hex;
  const alice = getAddress('0x000000000000000000000000000000000000a11c');
  const bob = getAddress('0x0000000000000000000000000000000000000b0b');

  beforeAll(async () => {
    chain = await hardhatChain();
    owner = await chain.wallet();
    agent = await chain.wallet();
    const account = (await chain.wallet()).account.address; // stands in for the BasicAccount here
    const hash = await owner.deployContract({ abi: payeeGateAbi, bytecode: payeeGateBytecode, args: [owner.account.address, account] });
    gate = getAddress((await chain.publicClient.waitForTransactionReceipt({ hash })).contractAddress!);
    payer = createGovernedPayer({ publicClient: chain.publicClient, owner, agent, account, gate, token: alice });
  });

  it('isAllowed is false before allow, true after, for that address only', async () => {
    expect(await payer.isAllowed(alice)).toBe(false);
    const { txHash } = await payer.allow(alice);
    expect(txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(await payer.isAllowed(alice)).toBe(true);
    expect(await payer.isAllowed(bob)).toBe(false);
  });

  it('isAllowed accepts lowercase addresses', async () => {
    expect(await payer.isAllowed(alice.toLowerCase() as Hex)).toBe(true);
  });

  it('allow is idempotent: an already-pinned payee sends no transaction', async () => {
    const before = await chain.publicClient.getBlockNumber();
    expect(await payer.allow(alice)).toEqual({});
    expect(await chain.publicClient.getBlockNumber()).toBe(before);
  });

  it('isAllowed follows an owner unpin', async () => {
    const hash = await owner.writeContract({ address: gate, abi: payeeGateAbi, functionName: 'setPinned', args: [alice, false] });
    await chain.publicClient.waitForTransactionReceipt({ hash });
    expect(await payer.isAllowed(alice)).toBe(false);
  });
});
