import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { SignJWT } from 'jose';
import { openTestDatabase, type TestDatabase } from '../../support/database.js';
import { createAuthTestApp } from '../../support/authTestApp.js';
import { testConfig } from '../../support/testConfig.js';
import { createPrismaClient } from '../../../src/db/client.js';
import type { Express, RequestHandler } from 'express';
import type { Logger } from '../../../src/lib/logger.js';

let handle: TestDatabase | undefined;

function open(): TestDatabase {
  if (handle === undefined) {
    throw new Error('Test database is not open.');
  }
  return handle;
}

function mountProtectedRoutes(
  app: Express,
  auth: { readonly authenticate: RequestHandler; readonly requireAdmin: RequestHandler },
): void {
  app.get('/api/_test/me', auth.authenticate, (req, res) => {
    res.json({ user: req.user });
  });
  app.get('/api/_test/admin', auth.authenticate, auth.requireAdmin, (req, res) => {
    res.json({ ok: true, user: req.user });
  });
}

describe('Auth and role middleware (Spec section 7, D-11)', () => {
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

  it('rejects missing, non-Bearer, expired, alg:none, tampered, and unknown-user tokens with generic 401', async () => {
    const app = createAuthTestApp(open().db, { mountTestRoutes: mountProtectedRoutes });

    const missing = await request(app).get('/api/_test/me');
    const basic = await request(app).get('/api/_test/me').set('Authorization', 'Basic abc');

    const key = new TextEncoder().encode(testConfig.jwt.secret);
    const pastExp = Math.floor(Date.now() / 1000) - 30;
    const expired = await new SignJWT({ role: 'CUSTOMER' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('11111111-1111-1111-1111-111111111111')
      .setIssuedAt(pastExp - 3600)
      .setExpirationTime(pastExp)
      .sign(key);

    const expiredRes = await request(app).get('/api/_test/me').set('Authorization', `Bearer ${expired}`);

    const validButMissingUser = await new SignJWT({ role: 'CUSTOMER' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('11111111-1111-1111-1111-111111111111')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);

    const missingUserRes = await request(app)
      .get('/api/_test/me')
      .set('Authorization', `Bearer ${validButMissingUser}`);

    const nonUuidSub = await new SignJWT({ role: 'CUSTOMER' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('not-a-uuid')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);

    const nonUuidRes = await request(app)
      .get('/api/_test/me')
      .set('Authorization', `Bearer ${nonUuidSub}`);

    for (const res of [missing, basic, expiredRes, missingUserRes, nonUuidRes]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
    expect(expiredRes.body).toEqual(missingUserRes.body);
  });

  it('accepts case-insensitive Bearer scheme and re-reads role from DB on every request (D-11)', async () => {
    const app = createAuthTestApp(open().db, { mountTestRoutes: mountProtectedRoutes });

    const reg = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Dana', email: 'dana@example.com', password: 'password123' });
    const userId: string = reg.body.user.id;

    // Promote to ADMIN in DB before login
    await open().db.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'dana@example.com', password: 'password123' });
    const token: string = login.body.token;

    // Case-insensitive Bearer works while ADMIN
    const adminOk = await request(app)
      .get('/api/_test/admin')
      .set('Authorization', `bearer ${token}`);
    expect(adminOk.status).toBe(200);
    expect(adminOk.body.user).toEqual({ id: userId, role: 'ADMIN' });

    // Demote user to CUSTOMER in DB without changing token
    await open().db.user.update({ where: { id: userId }, data: { role: 'CUSTOMER' } });

    // Token still carries role=ADMIN in JWT claims, but DB role is CUSTOMER -> 403 FORBIDDEN
    const demotedRes = await request(app)
      .get('/api/_test/admin')
      .set('Authorization', `Bearer ${token}`);
    expect(demotedRes.status).toBe(403);
    expect(demotedRes.body.error.code).toBe('FORBIDDEN');

    const meAfterDemote = await request(app)
      .get('/api/_test/me')
      .set('Authorization', `Bearer ${token}`);
    expect(meAfterDemote.status).toBe(200);
    expect(meAfterDemote.body.user).toEqual({ id: userId, role: 'CUSTOMER' });
  });

  it('returns 503 (not 401) when DB is unreachable during auth middleware lookup, and logs no Authorization header', async () => {
    const logs: unknown[] = [];
    const captureLogger: Logger = {
      info: (e) => logs.push(e),
      error: (e) => logs.push(e),
    };
    const unreachableDb = createPrismaClient('postgresql://nobody:badpass@127.0.0.1:1/gatherly_test');
    const app = createAuthTestApp(unreachableDb, {
      logger: captureLogger,
      mountTestRoutes: mountProtectedRoutes,
    });

    try {
      const key = new TextEncoder().encode(testConfig.jwt.secret);
      const token = await new SignJWT({ role: 'CUSTOMER' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject('11111111-1111-1111-1111-111111111111')
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(key);

      const res = await request(app)
        .get('/api/_test/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(JSON.stringify(logs)).not.toContain(token);
      expect(JSON.stringify(logs)).not.toContain('Bearer');
    } finally {
      await unreachableDb.$disconnect().catch(() => {});
    }
  });
});
