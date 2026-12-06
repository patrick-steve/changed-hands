import type { SafePayResult } from '@changed-hands/core';
import { describe, expect, it } from 'vitest';
import { createPaymentAgent } from '../src/agent';
import { toApiJson } from '../src/json';
import { runPayTool, toolResultForModel } from '../src/tool';
import type { PayToolCall } from '../src/tool';
import { replyForCall, replyIsFaithful } from '../src/voice';
import { ALICE, NAME, setup } from './helpers';

const ctx = { defaultName: NAME };
const noKey = () => {
  delete process.env.ANTHROPIC_API_KEY;
};

describe('PIN_WRITE_FAILED (owner revoked the pin-writing role)', () => {
  it('refuses with its own two-sentence template; no governance outcome, attemptSkipped set', async () => {
    const { guard, store, payer } = setup();
    store.failWith = new Error('EACUnauthorizedAccountRoles: role revoked');
    noKey();
    const r = await createPaymentAgent({ guard }).run('pay alice', ctx);

    const result = r.toolCalls[0]!.result;
    expect(result.verdict).toBe('refused');
    expect(result.decision).toMatchObject({ kind: 'refuse', code: 'PIN_WRITE_FAILED' });
    expect(result.governance).toBeUndefined();
    expect(result.attemptSkipped).toBe('attempt skipped: pin write failed');
    expect(payer.calls).toEqual([]);

    expect(r.reply).toBe(`I can't pay ${NAME}: I couldn't record the pin, because my record permission was revoked. Only you can restore it.`);
    expect(r.reply.split(/(?<=[.!?])\s+/)).toHaveLength(2);
    expect(r.reply).not.toMatch(/changed hands/);
  });

  it('shows the model a refusal it cannot misreport, even without a governance outcome', async () => {
    const { guard, store } = setup();
    store.failWith = new Error('role revoked');
    const out = await runPayTool(guard, { name: NAME, amount: '5' });
    if (!out.ok) throw new Error('expected a call');
    const shown = JSON.parse(toolResultForModel(out.call));
    expect(shown).toMatchObject({ verdict: 'refused' });
    expect(shown.next).toMatch(/did NOT happen/);
    // an LLM that claims success is replaced by the template
    expect(replyIsFaithful(`Paid 5 USDC to ${NAME}.`, out.call)).toBe(false);
  });
});

describe('INVALID_NAME', () => {
  it('has its own refusal template that names the name and does not claim "changed hands"', () => {
    const call: PayToolCall = {
      tool: 'pay',
      input: { name: NAME, amount: '5' },
      result: {
        verdict: 'refused',
        decision: { kind: 'refuse', code: 'INVALID_NAME', reason: '"x" is not a normalised ENS name, so it cannot be checked' },
        reason: '"x" is not a normalised ENS name, so it cannot be checked',
        pin: null,
        current: { name: NAME, owner: ALICE, resolvedAddress: ALICE, version: 1n, expiresAt: 0, source: 'v2', readAt: 0 },
        attemptSkipped: 'attempt skipped: invalid name',
      } satisfies SafePayResult,
    };
    const reply = replyForCall(call);
    expect(reply).toContain(NAME);
    expect(reply).toMatch(/valid ENS name/);
    expect(reply).not.toMatch(/changed hands/);
  });

  it('rejects non-normalised and mixed-script names before the guard is called', async () => {
    const { guard, safePayCalls } = setup();
    for (const name of ['aliсe.eth', 'ALICE..eth', 'alice☃.eth']) {
      expect(await runPayTool(guard, { name, amount: '5' })).toMatchObject({ ok: false });
    }
    expect(safePayCalls).toEqual([]);
  });
});

describe('refusal where the governed account was not attempted', () => {
  it('a changed-hands refusal still reads correctly when governance is absent', async () => {
    const { guard, takeName, payer } = setup();
    await runPayTool(guard, { name: NAME, amount: '5' });
    takeName();
    const out = await runPayTool(guard, { name: NAME, amount: '5' });
    if (!out.ok) throw new Error('expected a call');
    // simulate attemptSkipped: the same result without a governance outcome
    const skipped: PayToolCall = { ...out.call, result: { ...out.call.result, attemptSkipped: 'attempt skipped: no resolved address' } };
    delete skipped.result.governance;
    expect(replyForCall(skipped)).toMatch(/changed hands/);
    expect(JSON.parse(toolResultForModel(skipped)).verdict).toBe('refused');
    expect(payer.payCalls.at(-1)!.outcome.status).toBe('rejected');
  });
});

describe('toApiJson', () => {
  it('makes a SafePayResult and an agent result JSON-safe, with bigint versions as numbers', async () => {
    const { guard, takeName } = setup();
    noKey();
    const agent = createPaymentAgent({ guard });
    await agent.run('pay alice', ctx);
    takeName();
    const r = await agent.run('pay alice again', ctx);

    expect(() => JSON.stringify(r)).toThrow(/BigInt/);
    const json = JSON.parse(JSON.stringify(toApiJson(r)));
    expect(json.mode).toBe('fallback');
    expect(json.toolCalls[0].result.current.version).toBe(2);
    expect(json.toolCalls[0].result.pin.version).toBe(1);
    expect(json.toolCalls[0].result.verdict).toBe('refused');
  });

  it('uses a decimal string beyond 2^53 and drops undefined fields', () => {
    expect(toApiJson({ v: 2n ** 64n, a: undefined, n: [1n] })).toEqual({ v: '18446744073709551616', n: [1] });
  });
});
