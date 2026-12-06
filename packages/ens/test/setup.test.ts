// Offline: the setup script's funding threshold is one number (review N1).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { formatEther, parseEther } from 'viem';
import { describe, expect, it } from 'vitest';
import { SETUP_MIN_BALANCE_WEI } from '../src/setup';

const script = readFileSync(fileURLToPath(new URL('../scripts/setup-sepolia.ts', import.meta.url)), 'utf8');

describe('setup funding threshold', () => {
  it('is 0.01 ETH', () => {
    expect(SETUP_MIN_BALANCE_WEI).toBe(parseEther('0.01'));
    expect(formatEther(SETUP_MIN_BALANCE_WEI)).toBe('0.01');
  });

  it('the script checks and prints that same constant, with no other hard-coded amount', () => {
    expect(script).toContain('MIN_BALANCE = SETUP_MIN_BALANCE_WEI');
    expect(script).toContain('balance < MIN_BALANCE');
    expect(script).toContain('want at least ${formatEther(MIN_BALANCE)}');
    expect(script).not.toMatch(/parseEther\(|\b0\.00\d+\b/);
  });
});
