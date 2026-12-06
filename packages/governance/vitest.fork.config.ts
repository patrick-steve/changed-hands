import { defineConfig } from 'vitest/config';

// The full suite plus the Sepolia-fork test (FORK=1) against the real Bloxchain factory.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    fileParallelism: false,
    env: { FORK: '1' },
    testTimeout: 900_000,
    hookTimeout: 1_800_000,
  },
});
