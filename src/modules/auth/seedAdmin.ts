import bcrypt from 'bcrypt';
import { PRODUCTION_BCRYPT_COST } from '../../config.js';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { isUniqueConstraintViolation } from '../../lib/errors.js';
import { validateRegisterBody } from './validation.js';

export class SeedAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedAdminError';
  }
}

export interface SeedAdminResult {
  readonly status: 'created' | 'already_admin';
  readonly email: string;
  readonly message: string;
}

/**
 * Idempotent admin seed (Spec section 11).
 * Validates ADMIN_EMAIL, ADMIN_PASSWORD, and ADMIN_NAME using registration rules,
 * creates an ADMIN account if absent, no-ops if already ADMIN, and refuses to overwrite a CUSTOMER.
 * Never logs or includes passwords or hashes in output.
 */
export async function seedAdmin(
  db: PrismaClient,
  env: Record<string, string | undefined>,
  bcryptCost = PRODUCTION_BCRYPT_COST,
): Promise<SeedAdminResult> {
  const validated = validateRegisterBody({
    name: env.ADMIN_NAME,
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
  });

  if (!validated.ok) {
    const fields = validated.errors.map((e) => e.field).join(', ');
    throw new SeedAdminError(`Invalid or missing admin seed configuration for [${fields}].`);
  }

  const { name, email, password } = validated.value;

  const existing = await db.user.findUnique({
    where: { email },
    select: { role: true },
  });

  if (existing !== null) {
    if (existing.role === 'ADMIN') {
      return {
        status: 'already_admin',
        email,
        message: `Admin account already exists for ${email}; no changes made.`,
      };
    }
    throw new SeedAdminError(
      `Account for ${email} exists as CUSTOMER; manual promotion is required.`,
    );
  }

  const passwordHash = await bcrypt.hash(password, bcryptCost);

  try {
    await db.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: 'ADMIN',
      },
    });
    return {
      status: 'created',
      email,
      message: `Admin account created for ${email}.`,
    };
  } catch (err) {
    if (!isUniqueConstraintViolation(err, 'email')) {
      throw err;
    }
    // Re-read in case of concurrent seed execution.
    const concurrent = await db.user.findUnique({
      where: { email },
      select: { role: true },
    });
    if (concurrent?.role === 'ADMIN') {
      return {
        status: 'already_admin',
        email,
        message: `Admin account already exists for ${email}; no changes made.`,
      };
    }
    throw new SeedAdminError(
      `Account for ${email} exists as CUSTOMER; manual promotion is required.`,
    );
  }
}
