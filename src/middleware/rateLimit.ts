import type { RequestHandler } from 'express';
import { MemoryStore, rateLimit } from 'express-rate-limit';
import type { LimiterConfig } from '../config.js';
import { AppError, formatErrorResponse } from '../lib/errors.js';

interface RateLimitRequestInfo {
  readonly resetTime?: Date;
}

/**
 * Creates an isolated rate-limiter middleware with its own in-memory store (D-16, D-17, D-20, D-21, D-30).
 * Counts every attempt (successful and failed) and returns 429 RATE_LIMITED with Retry-After in seconds.
 */
export function createRateLimiter(config: LimiterConfig): RequestHandler {
  const windowMs = config.windowMinutes * 60_000;

  return rateLimit({
    windowMs,
    limit: config.max,
    store: new MemoryStore(),
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
    validate: { trustProxy: false, xForwardedForHeader: false },
    handler: (req, res) => {
      const info = (req as unknown as { rateLimit?: RateLimitRequestInfo }).rateLimit;
      const resetMs = info?.resetTime ? info.resetTime.getTime() - Date.now() : windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil(resetMs / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res
        .status(429)
        .json(formatErrorResponse(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.')));
    },
  });
}
