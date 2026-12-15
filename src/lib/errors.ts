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
  '53300',
  '08000',
  '08001',
  '08006',
  '08P01',
]);
const ADAPTER_CONNECTIVITY_KINDS = new Set([
  'DatabaseNotReachable',
  'ConnectionClosed',
  'SocketTimeout',
  'TlsConnectionError',
  'TooManyConnections',
]);
const MAX_ERROR_TRAVERSAL_DEPTH = 5;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readStringProperty(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const prop = value[key];
  return typeof prop === 'string' ? prop : undefined;
}

function collectErrorNodes(err: unknown): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const seen = new Set<object>();

  const visit = (value: unknown, depth: number): void => {
    if (depth > MAX_ERROR_TRAVERSAL_DEPTH || !isRecord(value) || seen.has(value)) {
      return;
    }
    seen.add(value);
    nodes.push(value);

    visit(value.cause, depth + 1);
    visit(value.originalError, depth + 1);
    if (isRecord(value.meta)) {
      visit(value.meta, depth + 1);
      visit(value.meta.driverAdapterError, depth + 1);
    }
  };

  visit(err, 0);
  return nodes;
}

interface NodeConstraintMetadata {
  readonly fields: string[];
  readonly indexes: string[];
  readonly table: string | undefined;
}

function collectTargetEntries(fields: string[], indexes: string[], value: unknown): void {
  const entries = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  for (const item of entries) {
    if (typeof item !== 'string') continue;
    if (item.endsWith('_key')) {
      indexes.push(item);
    } else {
      fields.push(item);
    }
  }
}

function collectConstraintShape(source: Record<string, unknown>, fields: string[], indexes: string[]): void {
  collectTargetEntries(fields, indexes, source.target);
  if (typeof source.constraint === 'string') {
    indexes.push(source.constraint);
  } else if (isRecord(source.constraint)) {
    collectTargetEntries(fields, indexes, source.constraint.fields);
    const idx = readStringProperty(source.constraint, 'index');
    if (idx !== undefined) {
      indexes.push(idx);
    }
  }
}

function extractNodeConstraintMetadata(node: Record<string, unknown>): NodeConstraintMetadata {
  const fields: string[] = [];
  const indexes: string[] = [];

  collectConstraintShape(node, fields, indexes);
  let table = readStringProperty(node, 'table');

  if (isRecord(node.meta)) {
    collectConstraintShape(node.meta, fields, indexes);
    table ??= readStringProperty(node.meta, 'table');
  }

  return { fields, indexes, table };
}

function matchesTargetField(meta: NodeConstraintMetadata, targetField: string): boolean {
  if (meta.fields.includes(targetField)) {
    return true;
  }
  for (const index of meta.indexes) {
    if (index === targetField) {
      return true;
    }
    if (meta.table !== undefined) {
      if (index === `${meta.table}_${targetField}_key`) {
        return true;
      }
    } else if (index.endsWith(`_${targetField}_key`) || index === `${targetField}_key`) {
      return true;
    }
  }
  return false;
}

function isNodeUniqueViolation(node: Record<string, unknown>): boolean {
  const code = readStringProperty(node, 'code');
  const originalCode = readStringProperty(node, 'originalCode');
  const kind = readStringProperty(node, 'kind');
  return (
    code === 'P2002' ||
    code === '23505' ||
    originalCode === '23505' ||
    kind === 'UniqueConstraintViolation'
  );
}

/**
 * Inspects an error tree (depth-bounded) to detect database connectivity failures (D-23).
 */
export function isDatabaseConnectivityError(err: unknown): boolean {
  for (const node of collectErrorNodes(err)) {
    const name = node.constructor?.name ?? '';
    if (name === 'PrismaClientInitializationError') return true;

    const code = readStringProperty(node, 'code');
    if (code !== undefined && (PRISMA_CONNECTIVITY_CODES.has(code) || PG_CONNECTIVITY_CODES.has(code))) {
      return true;
    }

    const originalCode = readStringProperty(node, 'originalCode');
    if (originalCode !== undefined && PG_CONNECTIVITY_CODES.has(originalCode)) {
      return true;
    }

    const kind = readStringProperty(node, 'kind');
    if (kind !== undefined && ADAPTER_CONNECTIVITY_KINDS.has(kind)) {
      return true;
    }

    const message = readStringProperty(node, 'message') ?? '';
    if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|Can't reach database server|Connection terminated/i.test(message)) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether an error is a unique constraint violation, optionally scoped to a column/constraint.
 * Global P2002 mapping is forbidden by D-23; call only on the specific operation that expects it.
 */
export function isUniqueConstraintViolation(err: unknown, targetField?: string): boolean {
  for (const node of collectErrorNodes(err)) {
    if (!isNodeUniqueViolation(node)) continue;
    if (targetField === undefined) return true;
    if (matchesTargetField(extractNodeConstraintMetadata(node), targetField)) {
      return true;
    }
  }
  return false;
}

export function isForeignKeyConstraintViolation(err: unknown): boolean {
  for (const node of collectErrorNodes(err)) {
    const code = readStringProperty(node, 'code');
    const originalCode = readStringProperty(node, 'originalCode');
    const kind = readStringProperty(node, 'kind');
    if (
      code === 'P2003' ||
      code === '23503' ||
      originalCode === '23503' ||
      kind === 'ForeignKeyConstraintViolation'
    ) {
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

