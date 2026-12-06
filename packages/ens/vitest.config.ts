import { defineConfig } from 'vitest/config';

// Offline unit tests only. Fork tests (Hardhat forking Sepolia) live in
// test/fork and run with `pnpm test:fork`.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/fork/**', '**/node_modules/**'],
  },
});
