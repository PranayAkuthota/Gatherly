import type { ErrorRequestHandler, RequestHandler } from 'express';
import {
  AppError,
  formatErrorResponse,
  getErrorLogInfo,
  internalError,
  isDatabaseConnectivityError,
  malformedJsonError,
  payloadTooLargeError,
  serviceUnavailableError,
} from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json(
    formatErrorResponse(new AppError(404, 'NOT_FOUND', 'The requested route does not exist.')),
  );
};

function isMalformedJsonError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const rec = err as { type?: unknown; status?: unknown };
  return rec.type === 'entity.parse.failed' || (err instanceof SyntaxError && rec.status === 400 && 'body' in err);
}

function isPayloadTooLargeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const rec = err as { type?: unknown; status?: unknown };
  return rec.type === 'entity.too.large' || rec.status === 413;
}

/**
 * Centralized Express 5 error middleware (D-22, D-23, D-31).
 * Never exposes stack traces, SQL, Prisma internals, or request payloads.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const requestId = req.requestId ?? 'unknown';

    if (isMalformedJsonError(err)) {
      const apiErr = malformedJsonError();
      res.status(apiErr.status).json(formatErrorResponse(apiErr));
      return;
    }

    if (isPayloadTooLargeError(err)) {
      const apiErr = payloadTooLargeError();
      res.status(apiErr.status).json(formatErrorResponse(apiErr));
      return;
    }

    if (err instanceof AppError) {
      res.status(err.status).json(formatErrorResponse(err));
      return;
    }

    const logInfo = getErrorLogInfo(err);
    logger.error({
      type: 'error',
      requestId,
      errorClass: logInfo.errorClass,
      ...(logInfo.prismaCode !== undefined ? { prismaCode: logInfo.prismaCode } : {}),
    });

    if (isDatabaseConnectivityError(err)) {
      const apiErr = serviceUnavailableError();
      res.status(apiErr.status).json(formatErrorResponse(apiErr));
      return;
    }

    const fallback = internalError();
    res.status(fallback.status).json(formatErrorResponse(fallback));
  };
}
