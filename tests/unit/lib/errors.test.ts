import { describe, it, expect } from 'vitest';
import {
  AppError,
  formatErrorResponse,
  getErrorLogInfo,
  isDatabaseConnectivityError,
  isUniqueConstraintViolation,
} from '../../../src/lib/errors.js';

describe('error formatting and classification (D-22, D-23, D-31)', () => {
  it('formats error envelope without stack traces or unexpected fields', () => {
    const err = new AppError(400, 'VALIDATION_ERROR', 'Validation failed.', [
      { field: 'email', message: 'Email is required.' },
    ]);
    expect(formatErrorResponse(err)).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed.',
        details: [{ field: 'email', message: 'Email is required.' }],
      },
    });
  });

  it('extracts only errorClass and prismaCode for safe error logging (D-31)', () => {
    class PrismaClientKnownRequestError extends Error {
      code = 'P2002';
      meta = { target: ['email'], secretPayload: 'password123' };
    }
    const info = getErrorLogInfo(new PrismaClientKnownRequestError('Unique constraint failed'));
    expect(info).toEqual({
      errorClass: 'PrismaClientKnownRequestError',
      prismaCode: 'P2002',
    });
    expect(JSON.stringify(info)).not.toContain('password123');
    expect(JSON.stringify(info)).not.toContain('Unique constraint failed');
  });

  it('identifies database connectivity errors', () => {
    expect(isDatabaseConnectivityError(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }))).toBe(true);
    expect(isDatabaseConnectivityError(Object.assign(new Error('Can not reach DB'), { code: 'P1001' }))).toBe(true);
    expect(isDatabaseConnectivityError(new Error('Some business logic error'))).toBe(false);
  });

  it('identifies P2002 unique violations on target column only', () => {
    const emailDup = Object.assign(new Error('Unique'), {
      code: 'P2002',
      meta: { target: ['email'] },
    });
    const otherDup = Object.assign(new Error('Unique'), {
      code: 'P2002',
      meta: { target: ['code'] },
    });
    const rawDup = Object.assign(new Error('Raw query failed. Code: `23505`'), {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { originalCode: '23505', constraint: { fields: ['code_key'] } } } },
    });
    expect(isUniqueConstraintViolation(emailDup, 'email')).toBe(true);
    expect(isUniqueConstraintViolation(otherDup, 'email')).toBe(false);
    expect(isUniqueConstraintViolation(rawDup, 'code_key')).toBe(true);
    expect(isUniqueConstraintViolation(rawDup, 'email')).toBe(false);
  });
});

