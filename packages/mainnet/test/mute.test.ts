import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache, getMutePanel } from '../src/index';
import fixtures from './fixtures/recorded.json';
import { recorded, stubFetchWithFixtures } from './replay';

beforeEach(() => clearCache());
afterEach(() => vi.unstubAllGlobals());

describe('getMutePanel (recorded mainnet responses)', () => {
  it('returns the verdict plus the previous owner\'s October USDC inflows', async () => {
    const { misses } = stubFetchWithFixtures();
    const panel = await getMutePanel();
    expect(panel).toEqual(recorded.cases.mutePanel.ok);
    expect(panel.changedHands).toBe(true);
    expect(panel.inflows).toEqual([]);
    expect(misses).toEqual([]);
  });

  it('only counts inflows inside the October 2026 UTC window', async () => {
    const { misses } = stubFetchWithFixtures();
    const panel = await getMutePanel();
    for (const f of panel.inflows) {
      expect(f.at).toBeGreaterThanOrEqual(Date.UTC(2026, 9, 1) / 1000);
      expect(f.at).toBeLessThan(Date.UTC(2026, 10, 1) / 1000);
    }
    expect(misses).toEqual([]);
  });

  it('ignores same-symbol tokens at other addresses and outbound transfers', async () => {
    const owner = '0x0C8bdC6A21A2b98F4f7C6958BE1b128Df1aa3c5B';
    const page = JSON.stringify({
      next_page_params: null,
      items: [
        // spoofed "USDC" at a different contract
        { transaction_hash: '0x' + 'aa'.repeat(32), timestamp: '2026-10-05T00:00:00.000000Z', from: { hash: '0x' + '11'.repeat(20) }, to: { hash: owner }, token: { address_hash: '0x' + '22'.repeat(20), symbol: 'USDC', decimals: '6' }, total: { value: '5000000000', decimals: '6' } },
        // real USDC but not to the owner
        { transaction_hash: '0x' + 'bb'.repeat(32), timestamp: '2026-10-06T00:00:00.000000Z', from: { hash: owner }, to: { hash: '0x' + '33'.repeat(20) }, token: { address_hash: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', decimals: '6' }, total: { value: '7000000', decimals: '6' } },
        // real USDC, to owner, inside window
        { transaction_hash: '0x' + 'cc'.repeat(32), timestamp: '2026-10-07T00:00:00.000000Z', from: { hash: '0x' + '44'.repeat(20) }, to: { hash: owner }, token: { address_hash: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', decimals: '6' }, total: { value: '12500000', decimals: '6' } },
      ],
    });
    const tt = Object.keys(fixtures.requests).find((k) => k.includes('/token-transfers'))!;
    stubFetchWithFixtures({ [tt]: { status: 200, body: page } });
    const panel = await getMutePanel();
    expect(panel.inflows).toEqual([{ txHash: '0x' + 'cc'.repeat(32), amountUsd: 12.5, token: 'USDC', at: Date.parse('2026-10-07T00:00:00Z') / 1000 }]);
  });
});
