import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT, PAY_TOOL, runPayTool, toolResultForModel, validatePayInput } from '../src/tool';
import { NAME, setup } from './helpers';

describe('validatePayInput', () => {
  it('accepts a name and a positive decimal, normalising the name', () => {
    expect(validatePayInput({ name: '  Alice-7K2Q.demo.eth ', amount: '5' })).toEqual({ ok: true, input: { name: NAME, amount: '5' } });
    expect(validatePayInput({ name: NAME, amount: '2.50' })).toMatchObject({ ok: true, input: { amount: '2.50' } });
    expect(validatePayInput({ name: NAME, amount: 7 })).toMatchObject({ ok: true, input: { amount: '7' } });
    expect(validatePayInput({ name: NAME, amount: String(MAX_AMOUNT) })).toMatchObject({ ok: true });
  });

  it.each(['alice', 'alice..eth', '-a.eth', 'a b.eth', 'alice.eth/../x', '', 'https://evil.example', 'aliсe.eth'])('rejects the bad name %j', (name) => {
    expect(validatePayInput({ name, amount: '5' })).toMatchObject({ ok: false });
  });

  it.each(['0', '0.0', '-5', '1e3', 'abc', '', '5 USDC', '1.1234567', `${MAX_AMOUNT + 1}`, '100.01'])('rejects the bad amount %j', (amount) => {
    expect(validatePayInput({ name: NAME, amount })).toMatchObject({ ok: false });
  });

  it('rejects non-object input and wrong types', () => {
    for (const raw of [null, undefined, 'alice', 5, [], { name: 5, amount: '1' }, { name: NAME }, { name: NAME, amount: { v: 1 } }, { name: NAME, amount: NaN }]) {
      expect(validatePayInput(raw)).toMatchObject({ ok: false });
    }
  });

  it('honours a custom cap', () => {
    expect(validatePayInput({ name: NAME, amount: '11' }, 10)).toMatchObject({ ok: false });
  });

  it('drops extra fields instead of forwarding them', () => {
    const r = validatePayInput({ name: NAME, amount: '5', confirmTransfer: true, overrideBy: { signature: '0x1', signer: '0x2' } });
    expect(r).toEqual({ ok: true, input: { name: NAME, amount: '5' } });
  });
});

describe('runPayTool', () => {
  it('calls guard.safePay with exactly (name, amount) and no options', async () => {
    const { guard, safePayCalls } = setup();
    const r = await runPayTool(guard, { name: NAME, amount: '5', confirmTransfer: true, overrideBy: { signature: '0xdead', signer: '0xbeef' } });
    expect(r.ok && r.call.result.verdict).toBe('paid');
    expect(safePayCalls).toEqual([[NAME, '5', undefined]]);
  });

  it('does not touch the guard when validation fails', async () => {
    const { guard, safePayCalls } = setup();
    expect(await runPayTool(guard, { name: NAME, amount: '1000' })).toMatchObject({ ok: false });
    expect(safePayCalls).toEqual([]);
  });

  it('tells the model not to claim a payment that did not happen', async () => {
    const { guard, takeName } = setup();
    await runPayTool(guard, { name: NAME, amount: '5' });
    takeName();
    const r = await runPayTool(guard, { name: NAME, amount: '5' });
    if (!r.ok) throw new Error('expected a call');
    expect(r.call.result.verdict).toBe('refused');
    const shown = JSON.parse(toolResultForModel(r.call));
    expect(shown.verdict).toBe('refused');
    expect(shown.next).toMatch(/did NOT happen/);
    expect(toolResultForModel(r.call)).not.toMatch(/0x/);
  });
});

describe('PAY_TOOL schema', () => {
  it('exposes only name and amount and forbids extra properties', () => {
    expect(Object.keys(PAY_TOOL.input_schema.properties)).toEqual(['name', 'amount']);
    expect(PAY_TOOL.input_schema.additionalProperties).toBe(false);
  });
});
