import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Logger } from '../lib/logger.js';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
  }
}

/**
 * Assigns a per-request ID and logs only safe metadata (method, route template, status, duration)
 * when the response finishes (D-31, Spec section 10). Never logs bodies or Authorization headers.
 */
export function createRequestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const requestId = randomUUID();
    req.requestId = requestId;
    const startNs = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const routePath =
        typeof (req.route as { path?: unknown } | undefined)?.path === 'string'
          ? `${req.baseUrl}${(req.route as { path: string }).path}`
          : req.path;

      logger.info({
        type: 'request',
        requestId,
        method: req.method,
        route: routePath,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    });

    next();
  };
}
