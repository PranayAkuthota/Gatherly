import { defineConfig } from 'vitest/config';

// Unit tests: pure functions only. No database, no network, no environment dependencies.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 5000,
  },
});
