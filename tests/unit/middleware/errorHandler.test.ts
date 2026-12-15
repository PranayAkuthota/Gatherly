import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import type { ErrorLogEntry, Logger, RequestLogEntry } from '../../../src/lib/logger.js';
import { createErrorHandler } from '../../../src/middleware/errorHandler.js';

function buildErrorApp(handlerError: unknown, logger: Logger) {
  const app = express();
  app.use((req, _res, next) => {
    req.requestId = 'req-test-123';
    next();
  });
  app.get('/boom', () => {
    throw handlerError;
  });
  app.use(createErrorHandler(logger));
  return app;
}

describe('createErrorHandler (D-22, D-23, D-31)', () => {
  it('returns generic 500 INTERNAL_ERROR without leaking stack traces, SQL, passwords, or Prisma messages', async () => {
    const errorLogs: ErrorLogEntry[] = [];
    const logger: Logger = {
      info(_entry: RequestLogEntry) {},
      error(entry: ErrorLogEntry) {
        errorLogs.push(entry);
      },
    };

    class PrismaClientKnownRequestError extends Error {
      code = 'P2022';
      meta = { column: 'secret_internal_col', url: 'postgresql://app:SuperSecretDbPass@localhost/db' };
    }

    const sensitivePrismaErr = new PrismaClientKnownRequestError(
      'Invalid `prisma.user.findUnique()` invocation: SELECT * FROM users WHERE password_hash = $1 -- SuperSecretDbPass',
    );

    const res = await request(buildErrorApp(sensitivePrismaErr, logger)).get('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      },
    });

    const serializedBody = JSON.stringify(res.body);
    expect(serializedBody).not.toContain('P2022');
    expect(serializedBody).not.toContain('SELECT');
    expect(serializedBody).not.toContain('SuperSecretDbPass');
    expect(serializedBody).not.toContain('PrismaClientKnownRequestError');

    expect(errorLogs).toEqual([
      {
        type: 'error',
        requestId: 'req-test-123',
        errorClass: 'PrismaClientKnownRequestError',
        prismaCode: 'P2022',
      },
    ]);
    const serializedLogs = JSON.stringify(errorLogs);
    expect(serializedLogs).not.toContain('SELECT');
    expect(serializedLogs).not.toContain('SuperSecretDbPass');
    expect(serializedLogs).not.toContain('secret_internal_col');
  });

  it('masks plain unexpected Error instances with 500 INTERNAL_ERROR and logs only safe errorClass', async () => {
    const errorLogs: ErrorLogEntry[] = [];
    const logger: Logger = {
      info() {},
      error(entry) {
        errorLogs.push(entry);
      },
    };

    const unexpected = new Error('Unexpected failure: postgresql://user:SecretPassword123@host:5432/prod');
    const res = await request(buildErrorApp(unexpected, logger)).get('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    expect(errorLogs).toEqual([
      {
        type: 'error',
        requestId: 'req-test-123',
        errorClass: 'Error',
      },
    ]);
    expect(JSON.stringify(errorLogs)).not.toContain('SecretPassword123');
    expect(JSON.stringify(res.body)).not.toContain('SecretPassword123');
  });

  it('returns 503 SERVICE_UNAVAILABLE when nested @prisma/adapter-pg error carries originalCode 57P01', async () => {
    const errorLogs: ErrorLogEntry[] = [];
    const logger: Logger = {
      info() {},
      error(entry) {
        errorLogs.push(entry);
      },
    };

    const shutdownErr = Object.assign(new Error('Raw query failed'), {
      code: 'P2010',
      meta: {
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: {
            kind: 'postgres',
            originalCode: '57P01',
            originalMessage: 'terminating connection due to administrator command',
          },
        },
      },
    });

    const res = await request(buildErrorApp(shutdownErr, logger)).get('/boom');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Service is temporarily unavailable.',
      },
    });
    expect(errorLogs).toEqual([
      {
        type: 'error',
        requestId: 'req-test-123',
        errorClass: 'Error',
        prismaCode: 'P2010',
      },
    ]);
  });
});
