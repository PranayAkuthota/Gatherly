export interface ErrorDetail {
  readonly field: string;
  readonly message: string;
}

export interface ErrorEnvelope {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly ErrorDetail[];
  };
}

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: readonly ErrorDetail[] | undefined;

  constructor(status: number, code: string, message: string, details?: readonly ErrorDetail[]) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const validationError = (details: readonly ErrorDetail[]) =>
  new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.', details);

export const malformedJsonError = () =>
  new AppError(400, 'MALFORMED_JSON', 'Request body contains malformed JSON.');

export const payloadTooLargeError = () =>
  new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the 10 KB limit.');

export const unsupportedMediaTypeError = () =>
  new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');

export const emailTakenError = () =>
  new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');

export const invalidCredentialsError = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');

export const unauthenticatedError = () =>
  new AppError(401, 'UNAUTHENTICATED', 'Authentication is required.');

export const forbiddenError = () =>
  new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');

export const serviceUnavailableError = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'Service is temporarily unavailable.');

export const internalError = () =>
  new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');

export const eventNotFoundError = () =>
  new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');

export const eventCodeTakenError = () =>
  new AppError(409, 'EVENT_CODE_TAKEN', 'An event with this code already exists.');

export const eventHasBookingsError = () =>
  new AppError(409, 'EVENT_HAS_BOOKINGS', 'Event cannot be deleted because bookings exist.');

export const eventHasConfirmedBookingsError = () =>
  new AppError(
    409,
    'EVENT_HAS_CONFIRMED_BOOKINGS',
    'Event start time cannot be changed when confirmed bookings exist.',
  );

export const eventAlreadyStartedError = () =>
  new AppError(409, 'EVENT_ALREADY_STARTED', 'This operation is not allowed after the event has started.');

export const insufficientSeatsError = () =>
  new AppError(409, 'INSUFFICIENT_SEATS', 'Not enough seats are available for this event.');

export const bookingNotFoundError = () =>
  new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');

export const bookingAlreadyCancelledError = () =>
  new AppError(409, 'BOOKING_ALREADY_CANCELLED', 'Booking has already been cancelled.');

export function formatErrorResponse(err: AppError): ErrorEnvelope {
  return {
    error: {
      code: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    },
  };
}

const PRISMA_CONNECTIVITY_CODES = new Set(['P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024']);
const PG_CONNECTIVITY_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ETIMEDOUT',
  'ECONNRESET',
  '57P01',
  '57P02',
  '57P03',
  '08000',
  '08001',
  '08006',
  '08P01',
]);

function readStringProperty(value: unknown, key: string): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const prop = (value as Record<string, unknown>)[key];
  return typeof prop === 'string' ? prop : undefined;
}

/**
 * Inspects an error tree (depth-bounded) to detect database connectivity failures (D-23).
 */
export function isDatabaseConnectivityError(err: unknown): boolean {
  const seen = new Set<object>();

  const check = (value: unknown, depth: number): boolean => {
    if (depth > 4 || typeof value !== 'object' || value === null || seen.has(value)) {
      return false;
    }
    seen.add(value);

    const name = value.constructor?.name ?? '';
    if (name === 'PrismaClientInitializationError') return true;

    const code = readStringProperty(value, 'code');
    if (code !== undefined && (PRISMA_CONNECTIVITY_CODES.has(code) || PG_CONNECTIVITY_CODES.has(code))) {
      return true;
    }

    const message = readStringProperty(value, 'message') ?? '';
    if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|Can't reach database server|Connection terminated/i.test(message)) {
      return true;
    }

    const rec = value as Record<string, unknown>;
    return (
      check(rec.cause, depth + 1) ||
      check(rec.originalError, depth + 1) ||
      check((rec.meta as Record<string, unknown> | undefined)?.driverAdapterError, depth + 1)
    );
  };

  return check(err, 0);
}

/**
 * Checks whether an error is a Prisma P2002 unique violation, optionally scoped to a column/constraint.
 * Global P2002 mapping is forbidden by D-23; call only on the specific operation that expects it.
 */
export function isUniqueConstraintViolation(err: unknown, targetField?: string): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = readStringProperty(err, 'code');
  const meta = (err as { meta?: unknown }).meta;
  const metaSerialized = typeof meta === 'object' && meta !== null ? JSON.stringify(meta) : '';
  const message = readStringProperty(err, 'message') ?? '';

  const isUnique =
    code === 'P2002' ||
    code === '23505' ||
    (code === 'P2010' &&
      (metaSerialized.includes('23505') ||
        metaSerialized.includes('UniqueConstraintViolation') ||
        message.includes('23505')));

  if (!isUnique) return false;
  if (targetField === undefined) return true;

  return metaSerialized.includes(targetField) || message.includes(targetField);
}

export function isForeignKeyConstraintViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = readStringProperty(err, 'code');
  if (code === 'P2003' || code === '23503') return true;
  const meta = (err as { meta?: unknown }).meta;
  if (typeof meta === 'object' && meta !== null) {
    const serialized = JSON.stringify(meta);
    if (serialized.includes('23503') || serialized.includes('ForeignKeyConstraintViolation')) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts only the error class name and Prisma error code (if any) for safe logging (D-31).
 */
export function getErrorLogInfo(err: unknown): {
  readonly errorClass: string;
  readonly prismaCode?: string;
} {
  if (typeof err !== 'object' || err === null) {
    return { errorClass: typeof err };
  }
  const errorClass = err.constructor?.name || 'Error';
  const code = readStringProperty(err, 'code');
  if (code !== undefined && /^P\d{4}$/.test(code)) {
    return { errorClass, prismaCode: code };
  }
  return { errorClass };
}

