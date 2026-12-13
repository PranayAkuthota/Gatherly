import type { RequestHandler } from 'express';
import { unsupportedMediaTypeError } from '../lib/errors.js';

/**
 * Enforces `application/json` Content-Type on endpoints that expect a JSON request body (Spec section 2.1, 5).
 */
export const requireJsonContentType: RequestHandler = (req, _res, next) => {
  if (!req.is('application/json')) {
    return next(unsupportedMediaTypeError());
  }
  next();
};
