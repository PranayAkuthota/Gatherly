import type { RequestHandler } from 'express';
import type { PrismaClient } from '../generated/prisma/client.js';
import { forbiddenError, serviceUnavailableError, unauthenticatedError } from '../lib/errors.js';
import { verifyAuthToken, type AuthRole } from '../modules/auth/jwt.js';

export interface AuthenticatedUser {
  readonly id: string;
  readonly role: AuthRole;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedUser;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractBearerToken(headerValue: string | undefined): string | null {
  if (typeof headerValue !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(headerValue.trim());
  return match?.[1] ?? null;
}

/**
 * Builds authentication and role-guard middleware bound to the given database client and JWT secret.
 * Every authenticated request re-reads the user's role from PostgreSQL (D-11, Spec section 7).
 */
export function createAuthMiddleware(db: PrismaClient | undefined, jwtSecret: string) {
  const authenticate: RequestHandler = async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (token === null) {
      return next(unauthenticatedError());
    }

    const payload = await verifyAuthToken(token, jwtSecret);
    if (!UUID_PATTERN.test(payload.userId)) {
      return next(unauthenticatedError());
    }

    if (db === undefined) {
      return next(serviceUnavailableError());
    }

    const user = await db.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, role: true },
    });

    if (user === null) {
      return next(unauthenticatedError());
    }

    req.user = { id: user.id, role: user.role };
    next();
  };

  const requireRole = (role: AuthRole): RequestHandler => {
    return (req, _res, next) => {
      if (req.user === undefined) {
        return next(unauthenticatedError());
      }
      if (req.user.role !== role) {
        return next(forbiddenError());
      }
      next();
    };
  };

  return {
    authenticate,
    requireRole,
    requireAdmin: requireRole('ADMIN'),
  };
}
