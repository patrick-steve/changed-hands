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
    expect(panel.inflows).toEqual([
      { txHash: '0x846230fc2de8957e894733ad4f945b459eef4851e62809fb21c80fb1f7c4dd1d', amountUsd: 1199.884468, token: 'USDC', at: 1791906935 },
      { txHash: '0x205725791aeb547e365f55d657784940a5582ce86b35214bb9c3c02b921e478a', amountUsd: 2241.199651, token: 'USDC', at: 1792456427 },
    ]);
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
    const owner = '0x86A41524CB61edd8B115A72Ad9735F8068996688';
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
