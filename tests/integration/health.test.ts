import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createPrismaClient } from '../../src/db/client.js';
import { silentLogger } from '../../src/lib/logger.js';
import { testConfig } from '../support/testConfig.js';

describe('GET /health', () => {
  it('returns 200 { status: "ok" } without auth or database access and sets Cache-Control: no-store', async () => {
    const app = createApp(testConfig, { logger: silentLogger });

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('still returns 200 even if the database is unreachable', async () => {
    const unreachableDb = createPrismaClient('postgresql://nobody:badpass@127.0.0.1:1/gatherly_test');
    const app = createApp(testConfig, { db: unreachableDb, logger: silentLogger });

    try {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    } finally {
      await unreachableDb.$disconnect().catch(() => {});
    }
  });

  it('trusts only the single reverse-proxy hop when trustedProxies is ["1"] and ignores spoofed leftmost X-Forwarded-For', async () => {
    const app = createApp(
      {
        ...testConfig,
        trustedProxies: ['1'],
        rateLimit: {
          login: { max: 1, windowMinutes: 15 },
          registration: { max: 5, windowMinutes: 60 },
        },
      },
      { logger: silentLogger },
    );

    const first = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '9.9.9.9, 198.51.100.4')
      .send({ email: 'bad', password: 'pw' });
    expect(first.status).toBe(400);

    // Same rightmost proxy-appended client IP (198.51.100.4) with a different spoofed leftmost IP still hits 429.
    const second = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '8.8.8.8, 198.51.100.4')
      .send({ email: 'bad', password: 'pw' });
    expect(second.status).toBe(429);
  });
});
