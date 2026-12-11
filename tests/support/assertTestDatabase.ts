// Runs before every integration test file (see vitest.integration.config.ts).
// Validates TEST_DATABASE_URL and points the application's DATABASE_URL at it.
import { assertSafeTestDatabaseUrl } from './databaseGuard.js';

process.env.DATABASE_URL = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
