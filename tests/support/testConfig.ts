import type { AppConfig } from '../../src/config.js';

// Test configuration injected into the application factory (D-32).
// bcrypt cost 4 keeps the suite fast; production uses 12 and a unit test asserts that default (D-33).
export const testConfig: AppConfig = {
  bcryptCost: 4,
  jwt: {
    secret: 'test-only-secret-that-is-at-least-thirty-two-bytes',
    expiresInSeconds: 3600,
  },
  rateLimit: {
    login: { max: 5, windowMinutes: 15 },
    registration: { max: 5, windowMinutes: 60 },
  },
  trustedProxies: [],
};
