import { defineConfig } from 'vitest/config';

// Unit tests: pure functions only. No database, no network, no environment dependencies.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 5000,
    coverage: {
      provider: 'v8',
      // Measure application source only. Excluded: generated Prisma code (not authored here) and
      // src/db, which is exercised by integration tests and is measured when that suite runs.
      include: ['src/**/*.ts'],
      exclude: ['src/generated/**', 'src/db/**'],
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: 'coverage/unit',
      // No thresholds yet. Coverage is a signal, not a target: set thresholds only after integration
      // coverage exists, and never by adding low-value tests to reach a number.
    },
  },
});
