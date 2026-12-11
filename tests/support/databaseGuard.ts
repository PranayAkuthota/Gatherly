// Fail-closed guard for integration tests. Pure function: no I/O, no connection attempts.
// Every rule below must hold, and any input that fails is refused.
//
// Error messages never include the submitted URL, because it may contain credentials.

export class DatabaseGuardError extends Error {
  constructor(reason: string) {
    super(`Refusing to run integration tests: ${reason}`);
    this.name = 'DatabaseGuardError';
  }
}

const ALLOWED_PROTOCOLS = new Set(['postgresql:', 'postgres:']);
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Returns the URL unchanged if it names a local PostgreSQL test database; otherwise throws.
 *
 * Rules:
 *  - present, non-blank, parseable as a URL
 *  - scheme is postgresql: or postgres:
 *  - host is exactly localhost, 127.0.0.1 or ::1 (no remote hosts, no host lists)
 *  - no query string or fragment, since libpq parameters such as host= or dbname= can redirect connections
 *  - database name is one path segment ending in _test, with at least one character before it
 */
export function assertSafeTestDatabaseUrl(value: string | undefined): string {
  if (value === undefined || value.trim() === '') {
    throw new DatabaseGuardError('TEST_DATABASE_URL is not set.');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DatabaseGuardError('TEST_DATABASE_URL is not a valid URL.');
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new DatabaseGuardError('TEST_DATABASE_URL must use the postgresql:// scheme.');
  }

  // WHATWG URL keeps brackets around IPv6 literals; strip them before comparing.
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!ALLOWED_HOSTS.has(host)) {
    throw new DatabaseGuardError('TEST_DATABASE_URL host must be localhost, 127.0.0.1 or ::1.');
  }

  if (url.search !== '' || url.hash !== '') {
    throw new DatabaseGuardError('TEST_DATABASE_URL must not contain query parameters or a fragment.');
  }

  const databaseName = url.pathname.replace(/^\//, '');
  if (!/^[^/]+_test$/.test(databaseName)) {
    throw new DatabaseGuardError('TEST_DATABASE_URL database name must be a single segment ending in "_test".');
  }

  return value;
}
