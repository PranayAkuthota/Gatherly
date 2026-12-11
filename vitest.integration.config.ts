import { defineConfig } from 'vitest/config';

// Integration tests: run against a real PostgreSQL test database named by TEST_DATABASE_URL.
// The setup file refuses to run unless that database is clearly a test database.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    setupFiles: ['tests/support/assertTestDatabase.ts'],
    // All integration files share one database and truncate tables; run them one at a time.
    fileParallelism: false,
    testTimeout: 15000,
  },
});
