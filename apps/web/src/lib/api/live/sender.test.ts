import { describe, expect, it } from 'vitest';

import type { Hex } from '../types';
import { createQueue, PendingTxs, serializeWallet, type SerialWallet } from './sender';

const hash = (n: number): Hex => `0x${n.toString(16).padStart(64, '0')}`;
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('createQueue', () => {
  it('runs tasks one at a time in call order, and a failure does not block the next', async () => {
    const enqueue = createQueue();
    const log: string[] = [];
    const task = (id: string, fail = false) => async () => {
      log.push(`start ${id}`);
      await tick();
      log.push(`end ${id}`);
      if (fail) throw new Error(id);
      return id;
    };
    const results = await Promise.allSettled([enqueue(task('a')), enqueue(task('b', true)), enqueue(task('c'))]);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
});

describe('serializeWallet', () => {
  it('never overlaps two sends from one key and reports each hash', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    let n = 0;
    const send = async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await tick();
      inFlight--;
      return hash(++n);
    };
    const fake = { writeContract: send, sendTransaction: send } as unknown as SerialWallet;
    const sent: Hex[] = [];
    const wallet = serializeWallet(fake, (h) => sent.push(h));
    const hashes = await Promise.all([
      wallet.writeContract({} as never),
      wallet.sendTransaction({} as never),
      wallet.writeContract({} as never),
    ]);
    expect(maxInFlight).toBe(1);
    expect(hashes).toEqual([hash(1), hash(2), hash(3)]);
    expect(sent).toEqual(hashes);
  });
});

describe('PendingTxs', () => {
  it('attributes sends inside track() to the name, and clears when it settles', async () => {
    const pending = new PendingTxs();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run = pending.track('a.demo.eth', 'take', async () => {
      await tick();
      pending.sent(hash(1));
      await gate;
    });
    await tick();
    await tick();
    expect(pending.get('a.demo.eth')).toEqual({ kind: 'take', txHash: hash(1) });
    pending.sent(hash(2)); // outside any track(): ignored
    expect(pending.get('a.demo.eth')).toEqual({ kind: 'take', txHash: hash(1) });
    release();
    await run;
    expect(pending.get('a.demo.eth')).toBeUndefined();
  });

  it('only clears its own entry: a newer operation on the same name keeps its pendingTx', async () => {
    const pending = new PendingTxs();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const older = pending.track('a.demo.eth', 'pay', async () => {
      pending.sent(hash(1));
      await gate;
    });
    const newer = pending.track('a.demo.eth', 'take', async () => {
      pending.sent(hash(2));
      await new Promise<void>(() => {}); // still mining
    });
    void newer;
    await tick();
    release();
    await older;
    expect(pending.get('a.demo.eth')).toEqual({ kind: 'take', txHash: hash(2) });
  });

  it('fileUnder moves later sends to another name', async () => {
    const pending = new PendingTxs();
    let seen: unknown;
    await pending.track('session.demo.eth', 'pay', async () => {
      pending.fileUnder('other.demo.eth');
      pending.sent(hash(3));
      seen = [pending.get('session.demo.eth'), pending.get('other.demo.eth')];
    });
    expect(seen).toEqual([undefined, { kind: 'pay', txHash: hash(3) }]);
    expect(pending.get('other.demo.eth')).toBeUndefined();
  });
});
