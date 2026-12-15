import bcrypt from 'bcrypt';
import { Router } from 'express';
import type { AppConfig } from '../../config.js';
import type { PrismaClient } from '../../generated/prisma/client.js';
import {
  emailTakenError,
  invalidCredentialsError,
  isUniqueConstraintViolation,
  serviceUnavailableError,
  validationError,
} from '../../lib/errors.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { requireJsonContentType } from '../../middleware/requireJson.js';
import { signAuthToken } from './jwt.js';
import { validateLoginBody, validateRegisterBody } from './validation.js';

/**
 * Auth router for Slice 1: POST /register and POST /login.
 * Rate limiters execute before validation so invalid submissions still consume the budget (Spec section 5).
 */
export function createAuthRouter(config: AppConfig, db: PrismaClient | undefined): Router {
  const router = Router();
  const registrationLimiter = createRateLimiter(config.rateLimit.registration);
  const loginLimiter = createRateLimiter(config.rateLimit.login);
  let dummyHashPromise: Promise<string> | undefined;

  const getDummyPasswordHash = (): Promise<string> => {
    if (dummyHashPromise === undefined) {
      dummyHashPromise = bcrypt
        .hash('gatherly-timing-guard', config.bcryptCost)
        .catch((err: unknown) => {
          dummyHashPromise = undefined;
          throw err;
        });
    }
    return dummyHashPromise;
  };

  router.post('/register', requireJsonContentType, registrationLimiter, async (req, res) => {
    const validated = validateRegisterBody(req.body);
    if (!validated.ok) {
      throw validationError(validated.errors);
    }

    if (db === undefined) {
      throw serviceUnavailableError();
    }

    // Hash password before insert (D-18); no duplicate-email pre-check query.
    const passwordHash = await bcrypt.hash(validated.value.password, config.bcryptCost);

    try {
      const user = await db.user.create({
        data: {
          name: validated.value.name,
          email: validated.value.email,
          passwordHash,
          role: 'CUSTOMER',
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          createdAt: true,
        },
      });

      res.status(201).json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          createdAt: user.createdAt.toISOString(),
        },
      });
    } catch (err) {
      if (isUniqueConstraintViolation(err, 'email')) {
        throw emailTakenError();
      }
      throw err;
    }
  });

  router.post('/login', requireJsonContentType, loginLimiter, async (req, res) => {
    const validated = validateLoginBody(req.body);
    if (!validated.ok) {
      throw validationError(validated.errors);
    }

    if (db === undefined) {
      throw serviceUnavailableError();
    }

    const user = await db.user.findUnique({
      where: { email: validated.value.email },
      select: { id: true, role: true, passwordHash: true },
    });

    const candidateHash = user !== null ? user.passwordHash : await getDummyPasswordHash();
    const matches = await bcrypt.compare(validated.value.password, candidateHash);
    if (user === null || !matches) {
      throw invalidCredentialsError();
    }

    const signed = await signAuthToken({ userId: user.id, role: user.role }, config.jwt);
    res.status(200).json(signed);
  });

  return router;
}

