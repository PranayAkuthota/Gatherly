import { describe, it, expect } from 'vitest';
import {
  PRODUCTION_BCRYPT_COST,
  loadConfigFromEnv,
  assertValidJwtSecret,
  resolveExpressTrustProxy,
} from '../../src/config.js';

const VALID_SECRET = 'a-very-long-test-secret-of-at-least-32-bytes';
const VALID_DB = 'postgresql://user:pass@localhost:5432/gatherly';

describe('application configuration (D-32, D-33)', () => {
  it('production default bcrypt cost is 12', () => {
    expect(PRODUCTION_BCRYPT_COST).toBe(12);
    const cfg = loadConfigFromEnv({
      DATABASE_URL: VALID_DB,
      JWT_SECRET: VALID_SECRET,
    });
    expect(cfg.app.bcryptCost).toBe(12);
  });

  it('loads default rate limits, 1-hour JWT expiry, and empty trusted proxies', () => {
    const cfg = loadConfigFromEnv({
      DATABASE_URL: VALID_DB,
      JWT_SECRET: VALID_SECRET,
    });
    expect(cfg.port).toBe(3000);
    expect(cfg.app.jwt.expiresInSeconds).toBe(3600);
    expect(cfg.app.rateLimit.login).toEqual({ max: 5, windowMinutes: 15 });
    expect(cfg.app.rateLimit.registration).toEqual({ max: 5, windowMinutes: 60 });
    expect(cfg.app.trustedProxies).toEqual([]);
  });

  it('parses comma-separated trusted proxies', () => {
    const cfg = loadConfigFromEnv({
      DATABASE_URL: VALID_DB,
      JWT_SECRET: VALID_SECRET,
      TRUSTED_PROXIES: ' 127.0.0.1 , 10.0.0.1 ',
    });
    expect(cfg.app.trustedProxies).toEqual(['127.0.0.1', '10.0.0.1']);
  });

  it('refuses a JWT secret shorter than 32 UTF-8 bytes and never echoes it', () => {
    const shortSecret = 'too-short-secret';
    expect(() => assertValidJwtSecret(shortSecret)).toThrow();
    try {
      assertValidJwtSecret(shortSecret);
    } catch (err) {
      expect((err as Error).message).not.toContain(shortSecret);
    }

    expect(() =>
      loadConfigFromEnv({
        DATABASE_URL: VALID_DB,
        JWT_SECRET: shortSecret,
      }),
    ).toThrow();
  });

  it('counts JWT secret length in UTF-8 bytes', () => {
    // 8 four-byte emojis = 32 UTF-8 bytes
    const emoji32Bytes = '😀'.repeat(8);
    expect(Buffer.byteLength(emoji32Bytes, 'utf8')).toBe(32);
    expect(() => assertValidJwtSecret(emoji32Bytes)).not.toThrow();
  });

  it('fails when DATABASE_URL is missing', () => {
    expect(() =>
      loadConfigFromEnv({
        JWT_SECRET: VALID_SECRET,
      }),
    ).toThrow();
  });

  it('resolves Express trust proxy safely: false by default, numeric hop count for single integer, or explicit proxy list', () => {
    expect(resolveExpressTrustProxy([])).toBe(false);
    expect(resolveExpressTrustProxy(['1'])).toBe(1);
    expect(resolveExpressTrustProxy(['127.0.0.1', '10.0.0.1'])).toEqual(['127.0.0.1', '10.0.0.1']);
  });

  it.each(['true', 'all', '*', '0.0.0.0/0', '::/0'])(
    'rejects blanket TRUSTED_PROXIES value %j',
    (unsafeProxy) => {
      expect(() =>
        loadConfigFromEnv({
          DATABASE_URL: VALID_DB,
          JWT_SECRET: VALID_SECRET,
          TRUSTED_PROXIES: unsafeProxy,
        }),
      ).toThrow();
    },
  );
});
