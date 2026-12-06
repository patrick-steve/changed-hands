/**
 * Per-key transaction senders, and in-flight tx tracking for `pendingTx`.
 *
 * Two keys sign everything:
 *   deployer (owner/relayer): register, setAddress, unregister, setPinned, grant/revoke the pin role
 *   agent:                    the pins text record, governed pay meta-transactions
 * Each is used from several packages (ens, governance) and by concurrent
 * requests, so each key gets ONE wallet client whose sends are serialised:
 * nonce assignment, signing and broadcast run one at a time per key, in
 * order, with viem's nonce manager tracking nonces still in the mempool.
 * Waiting for receipts happens outside the queue, so two visitors' txs can
 * still land in the same block.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

import { nonceManager, type Account, type Chain, type Transport, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import type { Hex } from '../types';
import type { PendingTx } from './map';

export type SerialWallet = WalletClient<Transport, Chain, Account>;

/** Runs async tasks one at a time, in call order; a failure never blocks later tasks. */
export function createQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}

/** The operation a request is running, so sends can be attributed to a demo name. */
interface TxContext {
  /** Where sends are filed now (fileUnder can move it, e.g. to the name the agent pays). */
  name: string;
  kind: PendingTx['kind'];
  /** name -> the last hash THIS operation filed there, to clean up only its own entries. */
  filed: Map<string, Hex>;
}

/**
 * In-memory map name -> the latest tx sent for it that has not finished.
 * Per server instance (another instance won't see it); `pendingTx` is a
 * progress hint for the UI, never a source of truth.
 */
export class PendingTxs {
  private readonly byName = new Map<string, PendingTx>();
  private readonly context = new AsyncLocalStorage<TxContext>();

  get(name: string): PendingTx | undefined {
    return this.byName.get(name);
  }

  /**
   * Run `fn`, attributing every tx it sends to `name` until it settles. On
   * settle it clears only entries still holding its own hash, so a concurrent
   * operation on the same name keeps its pendingTx.
   */
  async track<T>(name: string, kind: PendingTx['kind'], fn: () => Promise<T>): Promise<T> {
    const ctx: TxContext = { name, kind, filed: new Map() };
    try {
      return await this.context.run(ctx, fn);
    } finally {
      for (const [n, hash] of ctx.filed) {
        if (this.byName.get(n)?.txHash === hash) this.byName.delete(n);
      }
    }
  }

  /** File the current operation's next sends under `name` (no-op outside track()). */
  fileUnder(name: string): void {
    const ctx = this.context.getStore();
    if (ctx) ctx.name = name;
  }

  /** Called by the serial wallets after each broadcast. */
  sent(txHash: Hex): void {
    const ctx = this.context.getStore();
    if (!ctx) return;
    ctx.filed.set(ctx.name, txHash);
    this.byName.set(ctx.name, { kind: ctx.kind, txHash });
  }
}

/**
 * Wrap a wallet client so writeContract / sendTransaction go through one
 * queue per key and report each broadcast hash to `onSent`.
 */
export function serializeWallet(wallet: SerialWallet, onSent: (hash: Hex) => void = () => {}): SerialWallet {
  const enqueue = createQueue();
  const writeContract = wallet.writeContract.bind(wallet);
  const sendTransaction = wallet.sendTransaction.bind(wallet);
  const report = (hash: Hex) => {
    onSent(hash);
    return hash;
  };
  return Object.assign(wallet, {
    writeContract: ((args: Parameters<typeof writeContract>[0]) =>
      enqueue(() => writeContract(args)).then(report)) as typeof writeContract,
    sendTransaction: ((args: Parameters<typeof sendTransaction>[0]) =>
      enqueue(() => sendTransaction(args)).then(report)) as typeof sendTransaction,
  });
}

/** A local account with viem's nonce manager, so queued sends never reuse a pending nonce. */
export function managedAccount(privateKey: Hex): Account {
  return privateKeyToAccount(privateKey, { nonceManager });
}
