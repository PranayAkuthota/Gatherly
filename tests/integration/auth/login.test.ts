import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { openTestDatabase, type TestDatabase } from '../../support/database.js';
import { createAuthTestApp } from '../../support/authTestApp.js';
import { verifyAuthToken } from '../../../src/modules/auth/jwt.js';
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
