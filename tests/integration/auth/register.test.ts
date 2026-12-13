import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { openTestDatabase, type TestDatabase } from '../../support/database.js';
import { createAuthTestApp } from '../../support/authTestApp.js';
import { createPrismaClient } from '../../../src/db/client.js';
import type { ErrorLogEntry, Logger, RequestLogEntry } from '../../../src/lib/logger.js';

let handle: TestDatabase | undefined;

function open(): TestDatabase {
  if (handle === undefined) {
    throw new Error('Test database is not open.');
  }
  return handle;
}

describe('T-INT-01: POST /api/auth/register', () => {
  beforeAll(async () => {
    handle = await openTestDatabase();
  });

  afterAll(async () => {
    const opened = handle;
    handle = undefined;
    if (opened !== undefined) await opened.close();
  });

  beforeEach(async () => {
    await open().reset();
  });

  it('registers a new CUSTOMER, hashes password with bcrypt, sets security headers, and omits secrets', async () => {
    const app = createAuthTestApp(open().db);
    const password = 'CorrectHorseBattery9!';

    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: '  Alice Example  ',
        email: '  Alice@Example.COM ',
        password,
      });

    expect(res.status).toBe(201);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');

    expect(res.body).toEqual({
      user: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
        email: 'alice@example.com',
        name: 'Alice Example',
        role: 'CUSTOMER',
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      },
    });
    expect(JSON.stringify(res.body)).not.toContain(password);
    expect(res.body.user.passwordHash).toBeUndefined();

    const stored = await open().db.user.findUnique({ where: { email: 'alice@example.com' } });
    expect(stored).not.toBeNull();
    expect(stored!.role).toBe('CUSTOMER');
    expect(stored!.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, stored!.passwordHash)).toBe(true);
  });

  it('returns 409 EMAIL_TAKEN for duplicate normalized email and handles concurrent races via DB constraint', async () => {
    const app = createAuthTestApp(open().db);

    const first = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Alice', email: 'alice@example.com', password: 'password123' });
    expect(first.status).toBe(201);

    const dup = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Alice Two', email: '  ALICE@example.com ', password: 'password456' });
    expect(dup.status).toBe(409);
    expect(dup.body).toEqual({
      error: {
        code: 'EMAIL_TAKEN',
        message: expect.any(String),
      },
    });

    // Concurrent race on a fresh email (D-36)
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/auth/register')
        .send({ name: 'Race One', email: 'race@example.com', password: 'password123' }),
      request(app)
        .post('/api/auth/register')
        .send({ name: 'Race Two', email: 'RACE@example.com', password: 'password123' }),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([201, 409]);
  });

  it('rejects unknown top-level fields including role with 400 VALIDATION_ERROR', async () => {
    const app = createAuthTestApp(open().db);
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Mallory',
        email: 'mallory@example.com',
        password: 'password123',
        role: 'ADMIN',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toContainEqual(expect.objectContaining({ field: 'role' }));
    expect(JSON.stringify(res.body)).not.toContain('password123');
    expect(await open().db.user.count()).toBe(0);
  });

  it('returns 400 MALFORMED_JSON, 413 PAYLOAD_TOO_LARGE, and 415 UNSUPPORTED_MEDIA_TYPE', async () => {
    const app = createAuthTestApp(open().db);

    const unsupported = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'text/plain')
      .send('not json');
    expect(unsupported.status).toBe(415);
    expect(unsupported.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const malformed = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('MALFORMED_JSON');

    const oversized = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'a'.repeat(12000), email: 'a@b.co', password: 'password123' }));
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('enforces registration rate limit (counting invalid attempts) and ignores spoofed X-Forwarded-For by default', async () => {
    const app = createAuthTestApp(open().db, {
      config: {
        rateLimit: {
          login: { max: 5, windowMinutes: 15 },
          registration: { max: 2, windowMinutes: 60 },
        },
      },
    });

    const a1 = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '1.1.1.1')
      .send({ name: '', email: 'bad', password: 'short' });
    expect(a1.status).toBe(400);

    const a2 = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '2.2.2.2')
      .send({ name: 'Alice', email: 'alice@example.com', password: 'password123' });
    expect(a2.status).toBe(201);

    const a3 = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '3.3.3.3')
      .send({ name: 'Bob', email: 'bob@example.com', password: 'password123' });
    expect(a3.status).toBe(429);
    expect(a3.body.error.code).toBe('RATE_LIMITED');
    expect(Number(a3.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('returns 503 SERVICE_UNAVAILABLE on DB connectivity failure and never logs secrets', async () => {
    const logs: Array<RequestLogEntry | ErrorLogEntry> = [];
    const captureLogger: Logger = {
      info: (entry) => logs.push(entry),
      error: (entry) => logs.push(entry),
    };

    const unreachableDb = createPrismaClient('postgresql://nobody:badpass@127.0.0.1:1/gatherly_test');
    const app = createAuthTestApp(unreachableDb, { logger: captureLogger });

    try {
      const secretPassword = 'SuperSecretPassword99!';
      const res = await request(app)
        .post('/api/auth/register')
        .send({ name: 'Alice', email: 'alice@example.com', password: secretPassword });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      const serializedLogs = JSON.stringify(logs);
      expect(serializedLogs).not.toContain(secretPassword);
      expect(serializedLogs).not.toContain('alice@example.com');
      expect(serializedLogs).not.toContain('badpass');
    } finally {
      await unreachableDb.$disconnect().catch(() => {});
    }
  });
});
