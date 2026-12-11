import { describe, it, expect } from 'vitest';
import { assertSafeTestDatabaseUrl, DatabaseGuardError } from '../../support/databaseGuard.js';

// Guard for integration tests. It must fail closed: any URL that is not clearly a local
// PostgreSQL test database is refused before any connection is attempted.
// Test URLs use a placeholder secret. Assertions also check that the secret never appears in errors.

const SECRET = 'SECRET-PLACEHOLDER-9f3a';
const ok = (host: string, path = '/gatherly_test') => `postgresql://app:${SECRET}@${host}${path}`;

describe('integration database guard: accepted URLs', () => {
  it.each([
    ok('localhost:5432'),
    ok('127.0.0.1:5432'),
    ok('[::1]:5432'),
    `postgres://app:${SECRET}@127.0.0.1/gatherly_test`,
    ok('localhost'),
  ])('accepts a local PostgreSQL test URL', (url) => {
    expect(assertSafeTestDatabaseUrl(url)).toBe(url);
  });
});

describe('integration database guard: missing or malformed input', () => {
  it.each([undefined, '', '   '])('rejects missing or blank value %j', (value) => {
    expect(() => assertSafeTestDatabaseUrl(value)).toThrow(DatabaseGuardError);
  });

  it.each(['not a url', 'postgresql://', 'localhost/gatherly_test', 'postgresql://app@localhost'])(
    'rejects malformed value %j',
    (value) => {
      expect(() => assertSafeTestDatabaseUrl(value)).toThrow(DatabaseGuardError);
    },
  );
});

describe('integration database guard: scheme', () => {
  it.each([
    `mysql://app:${SECRET}@localhost:3306/gatherly_test`,
    `http://localhost/gatherly_test`,
    `file:///tmp/gatherly_test`,
    `sqlite:///gatherly_test.db`,
  ])('rejects non-PostgreSQL scheme in %j', (url) => {
    expect(() => assertSafeTestDatabaseUrl(url)).toThrow(DatabaseGuardError);
  });
});

describe('integration database guard: host', () => {
  it.each([
    ok('db.example.com:5432'),
    ok('10.0.0.5:5432'),
    ok('0.0.0.0:5432'),
    ok('localhost.example.com:5432'),
    ok('127.0.0.1.example.com:5432'),
    ok('[::ffff:127.0.0.1]:5432'),
    `postgresql://app:${SECRET}@:5432/gatherly_test`,
    ok('localhost,db.example.com:5432'),
    ok('LOCALHOST.example.com:5432'),
  ])('rejects a non-local or ambiguous host in %j', (url) => {
    expect(() => assertSafeTestDatabaseUrl(url)).toThrow(DatabaseGuardError);
  });
});

describe('integration database guard: query parameters that could redirect the connection', () => {
  it.each([
    '?host=db.example.com',
    '?hostaddr=10.0.0.5',
    '?dbname=gatherly',
    '?service=production',
    '?sslmode=disable',
  ])('rejects query parameter %s', (query) => {
    expect(() => assertSafeTestDatabaseUrl(ok('localhost:5432') + query)).toThrow(DatabaseGuardError);
  });
});

describe('integration database guard: database name', () => {
  it.each(['/gatherly', '/gatherly_testing', '/gatherly_test_old', '/_test', '/', '/nested/gatherly_test'])(
    'rejects database path %s',
    (path) => {
      expect(() => assertSafeTestDatabaseUrl(ok('localhost:5432', path))).toThrow(DatabaseGuardError);
    },
  );
});

describe('integration database guard: error output', () => {
  it('never includes the connection secret in any error message', () => {
    const attempts = [
      ok('db.example.com:5432'),
      `mysql://app:${SECRET}@localhost/gatherly_test`,
      `postgresql://app:${SECRET}@localhost:5432/gatherly`,
      `not-a-url-${SECRET}`,
    ];
    for (const url of attempts) {
      let message = '';
      try {
        assertSafeTestDatabaseUrl(url);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message.length).toBeGreaterThan(0);
      expect(message).not.toContain(SECRET);
    }
  });
});
