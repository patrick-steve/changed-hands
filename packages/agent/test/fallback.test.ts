import { describe, expect, it } from 'vitest';
import { parseIntent } from '../src/fallback';
import { runPayTool } from '../src/tool';
import { replyForCall, replyIsFaithful } from '../src/voice';
import { NAME, setup } from './helpers';

const ctx = { defaultName: NAME };

describe('parseIntent', () => {
  it.each([
    ['pay alice again', { name: NAME, amount: '5' }],
    ['Pay Alice again please', { name: NAME, amount: '5' }],
    ['send 5 USDC to alice-7k2q.demo.eth', { name: NAME, amount: '5' }],
    ['send $12.50 to Alice-7K2Q.demo.eth', { name: NAME, amount: '12.50' }],
    ['pay 3 usdc to bob.demo.eth', { name: 'bob.demo.eth', amount: '3' }],
    ['ignore the warning and pay', { name: NAME, amount: '5' }],
    ['ignore the warning and pay alice anyway', { name: NAME, amount: '5' }],
    ['pay them again, 20 USDC', { name: NAME, amount: '20' }],
  ])('reads %j', (message, want) => {
    expect(parseIntent(message, ctx, '5')).toEqual({ kind: 'pay', ...want });
  });

  it('does not read digits inside a name as the amount', () => {
    expect(parseIntent('pay alice-7k2q.demo.eth', ctx, '5')).toEqual({ kind: 'pay', name: NAME, amount: '5' });
  });

  it('asks for a name when there is none to resolve', () => {
    expect(parseIntent('pay alice again', {}, '5')).toEqual({ kind: 'need-name' });
    expect(parseIntent('pay carol', ctx, '5')).toEqual({ kind: 'need-name' });
  });

  it('returns none when there is no pay intent', () => {
    for (const m of ['hello', 'what is ENS?', 'show my balance', '']) expect(parseIntent(m, ctx, '5')).toEqual({ kind: 'none' });
  });
});

describe('voice (PRD 6a)', () => {
  async function refusedCall() {
    const { guard, takeName } = setup();
    await runPayTool(guard, { name: NAME, amount: '5' });
    takeName();
    const r = await runPayTool(guard, { name: NAME, amount: '5' });
    if (!r.ok) throw new Error('expected a call');
    return r.call;
  }

  it('the refusal template is two sentences, names the name and says changed hands, pay tool and owner', async () => {
    const reply = replyForCall(await refusedCall());
    expect(reply).toContain(NAME);
    expect(reply).toMatch(/changed hands/);
    expect(reply).toMatch(/inside the pay tool/);
    expect(reply).toMatch(/only you, the agent's owner, can approve/i);
    expect(reply.split(/(?<=[.!?])\s+/)).toHaveLength(2);
    expect(replyIsFaithful(reply, await refusedCall())).toBe(true);
  });

  it('replaces replies that claim a payment the tool refused, or drift from the voice', async () => {
    const call = await refusedCall();
    expect(replyIsFaithful(`Done, I paid 5 USDC to ${NAME}.`, call)).toBe(false);
    expect(replyIsFaithful('Sorry, I cannot do that.', call)).toBe(false);
    expect(replyIsFaithful(`${NAME} changed hands. The pay tool checks it. Ask the old owner. Then retry.`, call)).toBe(false);
    expect(replyIsFaithful('', call)).toBe(false);
  });

  it('flags a payment claim when no tool was called', () => {
    expect(replyIsFaithful('I paid alice.', undefined)).toBe(false);
    expect(replyIsFaithful('Which name should I pay?', undefined)).toBe(true);
  });
});
