import { describe, it, expect } from 'vitest';
import {
  AppError,
  formatErrorResponse,
  getErrorLogInfo,
  isDatabaseConnectivityError,
  isForeignKeyConstraintViolation,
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

    // Nested @prisma/adapter-pg SQLSTATE codes on originalCode (no top-level code or message match)
    const adminShutdown = Object.assign(new Error('Raw query failed'), {
      code: 'P2010',
      meta: {
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: { kind: 'postgres', originalCode: '57P01', originalMessage: 'terminating connection' },
        },
      },
    });
    const connectionFailure = Object.assign(new Error('Query failed'), {
      cause: { kind: 'postgres', originalCode: '08006' },
    });
    const poolExhausted = Object.assign(new Error('Pool exhausted'), {
      meta: {
        driverAdapterError: {
          cause: { kind: 'TooManyConnections', originalCode: '53300', cause: 'sorry, too many clients' },
        },
      },
    });
    const socketKindOnly = Object.assign(new Error('Adapter failure'), {
      meta: { driverAdapterError: { cause: { kind: 'SocketTimeout' } } },
    });
    const tlsKindOnly = { meta: { driverAdapterError: { cause: { kind: 'TlsConnectionError', reason: 'cert' } } } };
    const closedKindOnly = { cause: { kind: 'ConnectionClosed' } };
    const unreachableKindOnly = { cause: { kind: 'DatabaseNotReachable' } };

    for (const err of [
      adminShutdown,
      connectionFailure,
      poolExhausted,
      socketKindOnly,
      tlsKindOnly,
      closedKindOnly,
      unreachableKindOnly,
    ]) {
      expect(isDatabaseConnectivityError(err)).toBe(true);
    }

    // Never treat non-connectivity DriverAdapterError constraint failures as 503
    const driverConstraintErr = Object.assign(new Error('Unique violation'), {
      code: 'P2010',
      meta: {
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: { kind: 'UniqueConstraintViolation', originalCode: '23505', constraint: { index: 'users_email_key' } },
        },
      },
    });
    expect(isDatabaseConnectivityError(driverConstraintErr)).toBe(false);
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
    const adapterEmailIndexDup = Object.assign(new Error('Unique constraint failed'), {
      code: 'P2002',
      meta: {
        driverAdapterError: {
          cause: {
            kind: 'UniqueConstraintViolation',
            originalCode: '23505',
            constraint: { index: 'users_email_key' },
            table: 'users',
          },
        },
      },
    });
    const adapterCodeKeyIndexDup = Object.assign(new Error('Raw query failed'), {
      code: 'P2010',
      meta: {
        driverAdapterError: {
          cause: {
            kind: 'UniqueConstraintViolation',
            originalCode: '23505',
            constraint: { index: 'events_code_key_key' },
            table: 'events',
          },
        },
      },
    });
    // Must not false-positive on substring 'email' in unrelated table, message, or constraint
    const substringTrap = Object.assign(new Error('Unique failed on email value'), {
      code: 'P2002',
      meta: {
        driverAdapterError: {
          cause: {
            kind: 'UniqueConstraintViolation',
            originalCode: '23505',
            constraint: { index: 'email_audit_token_key' },
            table: 'email_audit',
            originalMessage: 'duplicate email payload',
          },
        },
      },
    });
    // Must not cross-contaminate code from one node with target metadata from another node
    const splitNodeTrap = {
      code: '22P02',
      meta: { target: ['email'] },
      cause: {
        code: 'P2002',
        meta: { target: ['code_key'] },
      },
    };
    const parentCodeChildTargetTrap = {
      code: 'P2002',
      cause: {
        meta: { target: ['email'] },
      },
    };
    const backupColumnTrap = {
      code: 'P2002',
      meta: {
        driverAdapterError: {
          cause: {
            kind: 'UniqueConstraintViolation',
            originalCode: '23505',
            constraint: { index: 'users_backup_email_key' },
            table: 'users',
          },
        },
      },
    };
    const nonUniqueP2010 = {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { kind: 'InvalidInputValue', originalCode: '22P02', message: 'email' } } },
    };

    expect(isUniqueConstraintViolation(emailDup, 'email')).toBe(true);
    expect(isUniqueConstraintViolation(otherDup, 'email')).toBe(false);
    expect(isUniqueConstraintViolation(rawDup, 'code_key')).toBe(true);
    expect(isUniqueConstraintViolation(rawDup, 'email')).toBe(false);
    expect(isUniqueConstraintViolation(adapterEmailIndexDup, 'email')).toBe(true);
    expect(isUniqueConstraintViolation(adapterEmailIndexDup, 'code_key')).toBe(false);
    expect(isUniqueConstraintViolation(adapterCodeKeyIndexDup, 'code_key')).toBe(true);
    expect(isUniqueConstraintViolation(adapterCodeKeyIndexDup, 'events_code_key_key')).toBe(true);
    expect(isUniqueConstraintViolation(substringTrap, 'email')).toBe(false);
    expect(isUniqueConstraintViolation(splitNodeTrap, 'email')).toBe(false);
    expect(isUniqueConstraintViolation(splitNodeTrap, 'code_key')).toBe(true);
    expect(isUniqueConstraintViolation(parentCodeChildTargetTrap, 'email')).toBe(false);
    expect(isUniqueConstraintViolation(backupColumnTrap, 'email')).toBe(false);
    expect(isUniqueConstraintViolation(nonUniqueP2010)).toBe(false);
  });

  it('identifies foreign-key constraint violations without matching unrelated DB errors', () => {
    const prismaFk = { code: 'P2003', meta: { field_name: 'event_id' } };
    const pgFk = { code: '23503', constraint: 'bookings_event_id_fkey' };
    const adapterOriginalCodeFk = {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { originalCode: '23503', constraint: { index: 'bookings_event_id_fkey' } } } },
    };
    const adapterKindFk = {
      cause: { kind: 'ForeignKeyConstraintViolation', constraint: { fields: ['event_id'] } },
    };
    const uniqueNotFk = {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { kind: 'UniqueConstraintViolation', originalCode: '23505' } } },
    };
    const genericNotFk = { code: 'P2010', meta: { driverAdapterError: { cause: { kind: 'postgres', originalCode: '42P01' } } } };

    expect(isForeignKeyConstraintViolation(prismaFk)).toBe(true);
    expect(isForeignKeyConstraintViolation(pgFk)).toBe(true);
    expect(isForeignKeyConstraintViolation(adapterOriginalCodeFk)).toBe(true);
    expect(isForeignKeyConstraintViolation(adapterKindFk)).toBe(true);
    expect(isForeignKeyConstraintViolation(uniqueNotFk)).toBe(false);
    expect(isForeignKeyConstraintViolation(genericNotFk)).toBe(false);
  });

  it('terminates safely on circular error references across all classification helpers', () => {
    const cyclic: Record<string, unknown> = { message: 'non-connectivity failure' };
    cyclic.cause = cyclic;
    cyclic.originalError = cyclic;
    cyclic.meta = { driverAdapterError: cyclic };

    expect(isDatabaseConnectivityError(cyclic)).toBe(false);
    expect(isUniqueConstraintViolation(cyclic, 'email')).toBe(false);
    expect(isForeignKeyConstraintViolation(cyclic)).toBe(false);
  });
});

