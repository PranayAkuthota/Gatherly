import { createPrismaClient } from '../../src/db/client.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { assertSafeTestDatabaseUrl } from './databaseGuard.js';

/**
 * Every table the application owns. When a table is added to the schema it must be added here.
 * The integration test DB-F02 fails until the list matches the database.
 */
export const APPLICATION_TABLES = ['bookings', 'events', 'users'] as const;

/** Prisma's migration history table. Tests read it but never truncate it. */
export const MIGRATION_TABLE = '_prisma_migrations';

export interface TestDatabase {
  readonly db: PrismaClient;
  /** Empties every application table. Refuses to run unless connected to a database named *_test. */
  reset(): Promise<void>;
  /** Disconnects the client. Call once, after the test file finishes. */
  close(): Promise<void>;
}

/**
 * Opens the dedicated test database named by TEST_DATABASE_URL, after the fail-closed guard has accepted it.
 * One call per test file. If this throws, no client is left open.
 */
export async function openTestDatabase(): Promise<TestDatabase> {
  const url = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  const db = createPrismaClient(url);
  try {
    await assertTestDatabaseName(db);
  } catch (error) {
    // Best-effort cleanup. A failed disconnect must not replace the original connection error.
    try {
      await db.$disconnect();
    } catch {
      // Ignored deliberately: the original error below is the one the developer needs.
    }
    throw error;
  }
  return {
    db,
    reset: () => resetApplicationTables(db),
    close: () => db.$disconnect(),
  };
}

/** Second check, against the live connection: the database the client reached must be a test database. */
export async function assertTestDatabaseName(db: PrismaClient): Promise<void> {
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  const name = rows[0]?.name ?? '';
  if (!/_test$/.test(name)) {
    throw new Error('Refusing destructive test operation: the connected database name does not end in "_test".');
  }
}

/**
 * Removes all rows from application tables. Explicit table list, no CASCADE: a foreign key that points at
 * an unlisted table makes the truncate fail instead of silently deleting unrelated data.
 * Identifiers come only from the constant APPLICATION_TABLES, never from input.
 */
export async function resetApplicationTables(db: PrismaClient): Promise<void> {
  await assertTestDatabaseName(db);
  const list = APPLICATION_TABLES.map((table) => `"${table}"`).join(', ');
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${list}`);
}

/**
 * Runs an operation that must fail and returns the error. Throws if the operation succeeds, so a test
 * cannot pass by silently accepting an invalid write.
 */
export async function captureRejection(operation: Promise<unknown>): Promise<unknown> {
  try {
    await operation;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the database operation to be rejected, but it succeeded.');
}

/**
 * Concatenates every string an error exposes (message, stack, code, meta and nested causes), so an assertion
 * can look for a database identifier without depending on which wrapper layer carries it. Test-only.
 */
export function errorText(error: unknown): string {
  const seen = new Set<object>();
  const parts: string[] = [];
  const visit = (value: unknown, depth: number): void => {
    if (depth > 6 || value === null || value === undefined) return;
    if (typeof value === 'string') {
      parts.push(value);
      return;
    }
    if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
      parts.push(String(value));
      return;
    }
    if (typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const key of Object.getOwnPropertyNames(value)) {
      visit((value as Record<string, unknown>)[key], depth + 1);
    }
  };
  visit(error, 0);
  return parts.join('\n');
}
