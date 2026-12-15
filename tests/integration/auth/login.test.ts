import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import { openTestDatabase, type TestDatabase } from '../../support/database.js';
import { createAuthTestApp } from '../../support/authTestApp.js';
import { verifyAuthToken } from '../../../src/modules/auth/jwt.js';
import type { ErrorLogEntry, Logger, RequestLogEntry } from '../../../src/lib/logger.js';
import { testConfig } from '../../support/testConfig.js';
import { createPrismaClient } from '../../../src/db/client.js';

let handle: TestDatabase | undefined;

function open(): TestDatabase {
  if (handle === undefined) {
    throw new Error('Test database is not open.');
  }
  return handle;
}

describe('POST /api/auth/login', () => {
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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs in with normalized email and returns HS256 JWT token and expiresAt', async () => {
    const app = createAuthTestApp(open().db);
    const password = 'ValidPassword123';

    const reg = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Bob', email: 'bob@example.com', password });
    expect(reg.status).toBe(201);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: '  BOB@Example.COM ', password });

    expect(login.status).toBe(200);
    expect(login.headers['cache-control']).toBe('no-store');
    expect(login.body).toEqual({
      token: expect.any(String),
      expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
    });

    const verified = await verifyAuthToken(login.body.token, testConfig.jwt.secret);
    expect(verified).toEqual({
      userId: reg.body.user.id,
      role: 'CUSTOMER',
    });
  });

  it('returns identical 401 INVALID_CREDENTIALS body for wrong password and unknown email', async () => {
    const app = createAuthTestApp(open().db);

    await request(app)
      .post('/api/auth/register')
      .send({ name: 'Bob', email: 'bob@example.com', password: 'ValidPassword123' });

    const wrongPass = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: 'WrongPassword' });

    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'missing@example.com', password: 'ValidPassword123' });

    expect(wrongPass.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPass.body).toEqual(unknownEmail.body);
    expect(wrongPass.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('runs bcrypt.compare using a memoized dummy hash on unknown emails without timing short-circuit', async () => {
    const app = createAuthTestApp(open().db);

    await request(app)
      .post('/api/auth/register')
      .send({ name: 'Bob', email: 'bob@example.com', password: 'ValidPassword123' });

    const hashSpy = vi.spyOn(bcrypt, 'hash');
    const compareSpy = vi.spyOn(bcrypt, 'compare');

    const [unknownOne, unknownTwo] = await Promise.all([
      request(app)
        .post('/api/auth/login')
        .send({ email: 'missing1@example.com', password: 'ValidPassword123' }),
      request(app)
        .post('/api/auth/login')
        .send({ email: 'missing2@example.com', password: 'gatherly-timing-guard' }),
    ]);

    const wrongPass = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: 'WrongPassword' });

    expect(unknownOne.status).toBe(401);
    expect(unknownTwo.status).toBe(401);
    expect(wrongPass.status).toBe(401);
    expect(unknownOne.body).toEqual(wrongPass.body);
    expect(unknownTwo.body).toEqual(wrongPass.body);

    // Concurrent unknown-email requests share one dummy hash generated at config.bcryptCost.
    expect(hashSpy).toHaveBeenCalledTimes(1);
    expect(hashSpy).toHaveBeenCalledWith('gatherly-timing-guard', testConfig.bcryptCost);
    expect(compareSpy).toHaveBeenCalledTimes(3);
  });

  it('clears the cached dummy hash Promise on hashing failure and recovers on retry', async () => {
    const logs: Array<RequestLogEntry | ErrorLogEntry> = [];
    const captureLogger: Logger = {
      info: (entry) => logs.push(entry),
      error: (entry) => logs.push(entry),
    };
    const app = createAuthTestApp(open().db, { logger: captureLogger });

    const hashSpy = vi
      .spyOn(bcrypt, 'hash')
      .mockImplementationOnce(() => Promise.reject(new Error('Simulated bcrypt failure secret_hash_detail')));
    const compareSpy = vi.spyOn(bcrypt, 'compare');

    const submittedPassword = 'SuperSecretAttemptPassword1!';
    const first = await request(app)
      .post('/api/auth/login')
      .send({ email: 'missing@example.com', password: submittedPassword });

    expect(first.status).toBe(500);
    expect(first.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: expect.any(String),
      },
    });
    expect(JSON.stringify(first.body)).not.toContain('Simulated bcrypt failure');
    expect(JSON.stringify(first.body)).not.toContain('secret_hash_detail');
    expect(JSON.stringify(first.body)).not.toContain(submittedPassword);
    expect(JSON.stringify(logs)).not.toContain('Simulated bcrypt failure');
    expect(JSON.stringify(logs)).not.toContain('secret_hash_detail');
    expect(JSON.stringify(logs)).not.toContain(submittedPassword);
    expect(compareSpy).not.toHaveBeenCalled();

    // Subsequent unknown-email attempt retries dummy hash generation instead of reusing a rejected Promise.
    const second = await request(app)
      .post('/api/auth/login')
      .send({ email: 'still-missing@example.com', password: submittedPassword });

    expect(second.status).toBe(401);
    expect(second.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(hashSpy).toHaveBeenCalledTimes(2);
    expect(compareSpy).toHaveBeenCalledTimes(1);
  });

  it('does not apply registration length/composition policy to login passwords', async () => {
    const app = createAuthTestApp(open().db);

    const shortAttempt = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: 'x' });

    expect(shortAttempt.status).toBe(401);
    expect(shortAttempt.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('enforces login rate limiter independently of registration rate limiter (D-21)', async () => {
    const app = createAuthTestApp(open().db, {
      config: {
        rateLimit: {
          login: { max: 2, windowMinutes: 15 },
          registration: { max: 2, windowMinutes: 60 },
        },
      },
    });

    await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'pw' });
    await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'pw' });
    const blocked = await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'pw' });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Registration limiter must still have its full independent budget
    const reg = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Carol', email: 'carol@example.com', password: 'password123' });
    expect(reg.status).toBe(201);
  });

  it('returns 503 SERVICE_UNAVAILABLE when DB is unreachable', async () => {
    const unreachableDb = createPrismaClient('postgresql://nobody:badpass@127.0.0.1:1/gatherly_test');
    const app = createAuthTestApp(unreachableDb);

    try {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'bob@example.com', password: 'password123' });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    } finally {
      await unreachableDb.$disconnect().catch(() => {});
    }
  });
});
