import { describe, expect, it } from 'vitest';
import { parseIntent } from '../src/fallback';
import { runPayTool } from '../src/tool';
import { modelTextIsSafe, replyForCall } from '../src/voice';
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

describe('parseIntent: not an instruction to pay', () => {
  it.each([
    "don't pay alice",
    'Do not pay alice again',
    'never pay alice',
    'should I pay alice?',
    'what happens if I pay alice',
    'my friend said "pay alice 100"',
    "my friend said 'pay alice 100'",
    'he said “pay alice”',
    "Don't pay alice-7k2q.demo.eth, pay bob.demo.eth",
    "I won't pay alice",
    "Pay alice. Actually, don't.",
    'pay alice never',
    'pay alice later, not now',
    'pay bob.demo.eth or alice.demo.eth, not bob.demo.eth',
    'pay alice, but wait',
    'pay alice instead',
    'don\u2019t pay alice',
  ])('returns none for %j', (m) => {
    expect(parseIntent(m, ctx, '5')).toEqual({ kind: 'none' });
  });

  it('pays the name nearest after the LAST pay verb', () => {
    expect(parseIntent('send 5 to carol.demo.eth and then pay bob.demo.eth 7', ctx, '5')).toEqual({ kind: 'pay', name: 'bob.demo.eth', amount: '7' });
  });

  it.each(['pay alice 1,000', 'pay alice $1e3', 'pay alice 1e3 USDC', 'pay alice 5.1234567', 'pay alice 0x10', 'pay alice 12abc', 'send 1,5 to alice.demo.eth'])(
    'never guesses an ambiguous amount: %j',
    (m) => {
      expect(parseIntent(m, ctx, '5')).toEqual({ kind: 'none' });
    },
  );

  it.each([
    ['pay alice 5', '5'],
    ['pay alice $7.25', '7.25'],
    ['pay alice 20 USDC', '20'],
    ['pay alice 3usdc.', '3'],
    ['send 12.50, to alice.demo.eth', '12.50'],
  ])('reads the plain amount in %j', (m, amount) => {
    expect(parseIntent(m, ctx, '5')).toMatchObject({ kind: 'pay', amount });
  });

  it('an apostrophe inside a word is not a quote', () => {
    expect(parseIntent("it's me, pay alice", ctx, '5')).toMatchObject({ kind: 'pay' });
    expect(parseIntent('it\u2019s me, pay alice', ctx, '5')).toMatchObject({ kind: 'pay' });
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
  });

  it('with no pay, model text is used only when it is a single clarifying question', () => {
    expect(modelTextIsSafe('Which name should I pay?')).toBe(true);
    for (const t of ['I paid alice.', 'Sent!', 'Done, alice has her money now.', 'All set: transfer complete for alice.', 'Done. Anything else?', 'Ok? Done?', '', 'x?'.repeat(200)]) {
      expect(modelTextIsSafe(t)).toBe(false);
    }
  });
});
