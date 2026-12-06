import { describe, expect, it } from 'vitest';
import { getMutePanel, getVerdict } from '../src/index';

// Real RPC + Blockscout. Run with:  LIVE=1 pnpm --filter @changed-hands/mainnet test
describe.skipIf(!process.env.LIVE)('live mainnet smoke', () => {
  it('mute.eth changed hands', async () => {
    const v = await getVerdict('mute.eth');
    console.log('LIVE verdict', JSON.stringify(v, null, 2));
    expect(v.changedHands).toBe(true);
  }, 60_000);

  it('nick.eth (migrated, never re-registered) has not changed hands', async () => {
    const v = await getVerdict('nick.eth');
    console.log('LIVE nick', JSON.stringify(v));
    expect(v.changedHands).toBe(false);
  }, 60_000);

  it('mute panel: a verdict plus an inflows list (possibly empty)', async () => {
    const p = await getMutePanel();
    console.log('LIVE panel', JSON.stringify(p, null, 2));
    expect(p.changedHands).toBe(true);
    expect(Array.isArray(p.inflows)).toBe(true);
  }, 60_000);
});
