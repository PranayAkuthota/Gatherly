export interface ValidationDetail {
  readonly field: string;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly ValidationDetail[] };

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function collectUnknownKeys(
  obj: Record<string, unknown>,
  allowedFields: readonly string[],
): ValidationDetail[] {
  const allowed = new Set(allowedFields);
  return Object.keys(obj)
    .filter((key) => !allowed.has(key))
    .map((key) => ({ field: key, message: 'Unknown field is not allowed.' }));
}

export function validateUuid(value: unknown, field = 'id'): ValidationResult<string> {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value.trim())) {
    return { ok: false, errors: [{ field, message: `${field} must be a valid UUID.` }] };
  }
  return { ok: true, value: value.trim() };
}

export function validateTrimmedString(
  value: unknown,
  field: string,
  maxCodePoints: number,
): ValidationResult<string> {
  if (typeof value !== 'string') {
    return { ok: false, errors: [{ field, message: `${field} must be a string.` }] };
  }
  const trimmed = value.trim();
  const len = [...trimmed].length;
  if (len === 0) {
    return { ok: false, errors: [{ field, message: `${field} is required.` }] };
  }
  if (len > maxCodePoints) {
    return { ok: false, errors: [{ field, message: `${field} must be at most ${maxCodePoints} characters.` }] };
  }
  return { ok: true, value: trimmed };
}
