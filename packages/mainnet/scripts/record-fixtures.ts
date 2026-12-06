/**
 * Records real Blockscout + RPC responses once so unit tests run offline.
 *   pnpm --filter @changed-hands/mainnet record-fixtures
 * Writes test/fixtures/recorded.json: { requests: { [key]: { status, body } }, cases: {...} }
 * `cases` holds what the live code returned at record time; tests assert the
 * offline replay reproduces exactly that, so fixtures cannot drift from code.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getMutePanel, getVerdict } from '../src/index';
import { requestKey } from '../test/request-key';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../test/fixtures/recorded.json');
const requests: Record<string, { status: number; body: string }> = {};

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const res = await realFetch(input, init);
  const body = await res.clone().text();
  requests[requestKey(url, typeof init?.body === 'string' ? init.body : undefined)] = { status: res.status, body };
  return res;
}) as typeof fetch;

const pause = () => new Promise((r) => setTimeout(r, 1500));

// Chosen from the 4,899-registration research scan (research/why H-changed-hands-killtest.md).
const NAMES = {
  muteStory: 'mute.eth', // re-registered 5 Dec 2026, no premium
  premium: '8881.eth', // re-registered 5 Dec 2026 paying a USDC premium
  firstRegistration: 'stralynt.eth', // first-ever registration, no ENSv1 or earlier ENSv2 history
  migrated: 'nick.eth', // ENSv1 name migrated by its owner: v2 mint is not a purchase
  unknown: 'zzzqqqxx9912.eth', // never registered
} as const;

const cases: Record<string, unknown> = {};
for (const [key, name] of Object.entries(NAMES)) {
  await pause();
  try {
    cases[key] = { ok: await getVerdict(name) };
  } catch (e) {
    cases[key] = { error: (e as Error).name };
  }
}
await pause();
cases.mutePanel = { ok: await getMutePanel() };

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ recordedAt: new Date().toISOString(), names: NAMES, requests, cases }, null, 1));
console.log(`wrote ${out}: ${Object.keys(requests).length} requests`);
console.log(JSON.stringify(cases, null, 1));
