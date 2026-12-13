import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  openTestDatabase,
  APPLICATION_TABLES,
  captureRejection,
  errorText,
  type TestDatabase,
} from '../../support/database.js';

// T-DB-01: database foundation. Infrastructure only: the test database, cleanup, the users table and its
// constraints. Registration is not exercised here.
//
// Precondition: the migration is applied (npm run db:test -- migrate deploy). Without it these tests fail
// with a database error about a missing table or the missing migration table. That is an infrastructure
// precondition, not a registration RED.
//
// Constraint evidence has two independent parts:
//  1. Catalogue tests (DB-F12 to DB-F14) read PostgreSQL's own catalogues. They do not depend on how Prisma
//     formats errors, so they are the primary proof that the constraints exist.
//  2. Behavioural tests (DB-F07 to DB-F11) confirm the invalid write is rejected and leaves no row. They also
//     look for the constraint name in the error text gathered by errorText(). That error shape has not yet been
//     confirmed on the Mac; the runbook makes that confirmation a gate.

let handle: TestDatabase | undefined;

function open(): TestDatabase {
  if (handle === undefined) {
    throw new Error('Test database is not open. The beforeAll error above is the root cause.');
  }
  return handle;
}

const insertUser = (email: string, name = 'Test User') =>
  open().db.$executeRaw`INSERT INTO users (name, email, password_hash) VALUES (${name}, ${email}, ${'hash-placeholder'})`;

// Literal SQL with no interpolated identifiers. Tagged-template parameters are values only, so a table name
// can never be passed through them.
const userCount = async (): Promise<number> =>
  Number((await open().db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM users`)[0]?.count);

const migrationRowCount = async (): Promise<number> =>
  Number((await open().db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM _prisma_migrations`)[0]?.count);

describe('T-DB-01: database foundation', () => {
  beforeAll(async () => {
    handle = await openTestDatabase();
  });

  afterAll(async () => {
    // If beforeAll failed, handle is undefined and there is nothing to close. Returning early means cleanup
    // cannot replace the original connection error with a TypeError.
    const opened = handle;
    handle = undefined;
    if (opened === undefined) return;
    await opened.close();
  });

  beforeEach(async () => {
    await open().reset();
  });

  it('DB-F01 is connected to a database whose name ends in _test', async () => {
    const rows = await open().db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    expect(rows[0]?.name).toMatch(/_test$/);
  });

  it('DB-F02 the application table list matches every public table except the migration table', async () => {
    const rows = await open().db.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> ${'_prisma_migrations'}
      ORDER BY table_name`;
    expect(rows.map((r) => r.table_name)).toEqual([...APPLICATION_TABLES].sort());
  });

  it('DB-F03 reset removes application rows', async () => {
    await insertUser('reset-probe@example.test');
    await open().reset();
    expect(await userCount()).toBe(0);
  });

  it('DB-F04 reset never touches the migration history table', async () => {
    const before = await migrationRowCount();
    await open().reset();
    const after = await migrationRowCount();
    expect(after).toBe(before);
    expect(after).toBeGreaterThan(0);
  });

  it('DB-F05 assigns the user ID in the database as a UUID', async () => {
    await insertUser('uuid-probe@example.test');
    const rows = await open().db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM users`;
    expect(rows[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('DB-F06 defaults role to CUSTOMER and sets created_at to a timestamptz from the database', async () => {
    await insertUser('defaults-probe@example.test');
    const rows = await open().db.$queryRaw<{ role: string; created_at: Date }[]>`
      SELECT role::text AS role, created_at FROM users`;
    expect(rows[0]?.role).toBe('CUSTOMER');
    expect(rows[0]?.created_at).toBeInstanceOf(Date);
    const types = await open().db.$queryRaw<{ data_type: string }[]>`
      SELECT data_type FROM information_schema.columns
      WHERE table_name = 'users' AND column_name = 'created_at'`;
    expect(types[0]?.data_type).toBe('timestamp with time zone');
  });

  it('DB-F07 rejects an email containing uppercase letters', async () => {
    const error = await captureRejection(insertUser('Mixed@Example.test'));
    expect(errorText(error)).toContain('users_email_lowercase_check');
    expect(await userCount()).toBe(0);
  });

  it('DB-F08 rejects an email containing whitespace', async () => {
    const error = await captureRejection(insertUser('a b@example.test'));
    expect(errorText(error)).toContain('users_email_no_whitespace_check');
    expect(await userCount()).toBe(0);
  });

  it('DB-F09 rejects an empty name and a name longer than 100 characters', async () => {
    const empty = await captureRejection(insertUser('empty-name@example.test', ''));
    expect(errorText(empty)).toContain('users_name_length_check');
    // PostgreSQL enforces VARCHAR(100) before evaluating the CHECK constraint.
    const long = await captureRejection(insertUser('long-name@example.test', 'x'.repeat(101)));
    const longError = errorText(long);
    expect(longError).toContain('22001');
    expect(longError).toContain('LengthMismatch');
    expect(await userCount()).toBe(0);
  });

  it('DB-F10 rejects a duplicate email and keeps the first row', async () => {
    await insertUser('duplicate@example.test');
    const error = await captureRejection(insertUser('duplicate@example.test'));
    expect(errorText(error)).toMatch(/duplicate key value violates unique constraint|users_email_key/);
    expect(await userCount()).toBe(1);
  });

  it('DB-F11 rejects a role outside the enum and leaves no row', async () => {
    const error = await captureRejection(
      open().db.$executeRaw`INSERT INTO users (name, email, password_hash, role)
                            VALUES ('Bad Role', 'bad-role@example.test', 'hash', 'SUPERUSER'::user_role)`,
    );
    expect(errorText(error)).toMatch(/invalid input value for enum user_role/);
    expect(await userCount()).toBe(0);
  });

  // Catalogue tests: read PostgreSQL's own metadata. These do not depend on Prisma's error formatting.

  it('DB-F12 the users table has exactly the three approved CHECK constraints', async () => {
    const rows = await open().db.$queryRaw<{ conname: string }[]>`
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'users'::regclass AND contype = 'c'
      ORDER BY conname`;
    expect(rows.map((r) => r.conname)).toEqual([
      'users_email_lowercase_check',
      'users_email_no_whitespace_check',
      'users_name_length_check',
    ]);
  });

  it('DB-F13 a unique index exists on users(email)', async () => {
    const rows = await open().db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'users' AND indexdef LIKE 'CREATE UNIQUE INDEX%'`;
    expect(rows.some((r) => r.indexdef.includes('(email)'))).toBe(true);
  });

  it('DB-F14 the user_role enum has exactly CUSTOMER and ADMIN, in that order', async () => {
    const rows = await open().db.$queryRaw<{ enumlabel: string }[]>`
      SELECT e.enumlabel FROM pg_enum e
      JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'user_role'
      ORDER BY e.enumsortorder`;
    expect(rows.map((r) => r.enumlabel)).toEqual(['CUSTOMER', 'ADMIN']);
  });
});
