import { defineConfig } from 'vitest/config';

// Fork tests: an in-process Hardhat network forking Sepolia (test/fork/hardhat.ts).
// Run with `pnpm test:fork`; they hit SEPOLIA_RPC_URL on a cold cache.
export default defineConfig({
  test: {
    include: ['test/fork/**/*.test.ts'],
    env: { FORK: '1' },
    testTimeout: 300_000,
    hookTimeout: 300_000,
    fileParallelism: false,
  },
});
