import type { Express, RequestHandler } from 'express';
import { createApp } from '../../src/app.js';
import type { AppConfig } from '../../src/config.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import type { Logger } from '../../src/lib/logger.js';
import { silentLogger } from '../../src/lib/logger.js';
import { testConfig } from './testConfig.js';

export interface AuthTestAppOptions {
  readonly config?: Partial<AppConfig>;
  readonly logger?: Logger;
  readonly mountTestRoutes?: (
    app: Express,
    auth: { readonly authenticate: RequestHandler; readonly requireAdmin: RequestHandler },
  ) => void;
}

/**
 * Creates a fresh Express instance wired to the test database for Slice 1 integration tests.
 * Preserves tests/support/testApp.ts untouched.
 */
export function createAuthTestApp(db: PrismaClient, options: AuthTestAppOptions = {}): Express {
  const mergedConfig: AppConfig = {
    ...testConfig,
    ...options.config,
    jwt: {
      ...testConfig.jwt,
      ...options.config?.jwt,
    },
    rateLimit: {
      login: options.config?.rateLimit?.login ?? testConfig.rateLimit.login,
      registration: options.config?.rateLimit?.registration ?? testConfig.rateLimit.registration,
    },
    trustedProxies: options.config?.trustedProxies ?? testConfig.trustedProxies,
  };

  return createApp(mergedConfig, {
    db,
    logger: options.logger ?? silentLogger,
    ...(options.mountTestRoutes ? { mountTestRoutes: options.mountTestRoutes } : {}),
  });
}
