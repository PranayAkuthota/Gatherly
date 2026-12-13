import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import { assertValidJwtSecret, resolveExpressTrustProxy, type AppConfig } from './config.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { consoleLogger, type Logger } from './lib/logger.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { createBookingsRouter } from './modules/bookings/routes.js';
import { createEventsRouter } from './modules/events/routes.js';

export interface CreateAppDependencies {
  readonly db?: PrismaClient;
  readonly logger?: Logger;
  readonly mountTestRoutes?: (
    app: Express,
    auth: { readonly authenticate: RequestHandler; readonly requireAdmin: RequestHandler },
  ) => void;
}

/**
 * Application factory (D-32). Accepts injected configuration and dependencies.
 * Preserves compatibility with single-argument callers such as tests/support/testApp.ts.
 */
export function createApp(config: AppConfig, deps: CreateAppDependencies = {}): Express {
  assertValidJwtSecret(config.jwt.secret);

  const logger = deps.logger ?? consoleLogger;
  const app = express();

  // Explicit trusted proxy configuration; default is false so X-Forwarded-For is never trusted (D-29).
  app.set('trust proxy', resolveExpressTrustProxy(config.trustedProxies));

  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(createRequestLogger(logger));
  app.use(express.json({ limit: '10kb' }));

  const auth = createAuthMiddleware(deps.db, config.jwt.secret);

  // Unauthenticated, DB-free health check for platform liveness probes (registered before 404).
  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/api/auth', createAuthRouter(config, deps.db));
  app.use('/api/events', createEventsRouter(deps.db, auth));
  app.use('/api/bookings', createBookingsRouter(deps.db, auth));

  if (deps.mountTestRoutes !== undefined) {
    deps.mountTestRoutes(app, {
      authenticate: auth.authenticate,
      requireAdmin: auth.requireAdmin,
    });
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
