import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import { assertValidJwtSecret, type AppConfig } from './config.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { unsupportedMediaTypeError } from './lib/errors.js';
import { consoleLogger, type Logger } from './lib/logger.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createAuthRouter } from './modules/auth/routes.js';

export interface CreateAppDependencies {
  readonly db?: PrismaClient;
  readonly logger?: Logger;
  readonly mountTestRoutes?: (
    app: Express,
    auth: { readonly authenticate: RequestHandler; readonly requireAdmin: RequestHandler },
  ) => void;
}

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

/**
 * Application factory (D-32). Accepts injected configuration and dependencies.
 * Preserves compatibility with single-argument callers such as tests/support/testApp.ts.
 */
export function createApp(config: AppConfig, deps: CreateAppDependencies = {}): Express {
  assertValidJwtSecret(config.jwt.secret);

  const logger = deps.logger ?? consoleLogger;
  const app = express();

  // Explicit trusted proxy configuration; default is false so X-Forwarded-For is never trusted (D-29).
  app.set('trust proxy', config.trustedProxies.length > 0 ? [...config.trustedProxies] : false);

  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(createRequestLogger(logger));

  // Enforce application/json before body parsing so non-JSON requests fail with 415 (Spec section 2.1, 5).
  app.use((req, _res, next) => {
    if (BODY_METHODS.has(req.method) && !req.is('application/json')) {
      return next(unsupportedMediaTypeError());
    }
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  app.use('/api/auth', createAuthRouter(config, deps.db));

  if (deps.mountTestRoutes !== undefined) {
    const auth = createAuthMiddleware(deps.db, config.jwt.secret);
    deps.mountTestRoutes(app, {
      authenticate: auth.authenticate,
      requireAdmin: auth.requireAdmin,
    });
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
