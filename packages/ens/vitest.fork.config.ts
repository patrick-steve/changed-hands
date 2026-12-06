import { defineConfig } from 'vitest/config';

// Fork tests: an in-process Hardhat network forking Sepolia (test/fork/hardhat.ts).
// Run with `pnpm test:fork`; RPC goes through test/fork/rpc-cache.ts.
export default defineConfig({
  test: {
    include: ['test/fork/**/*.test.ts'],
    env: { FORK: '1' },
    testTimeout: 600_000,
    hookTimeout: 600_000,
    fileParallelism: false,
  },
});
