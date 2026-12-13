import { z } from 'zod';

// Name, email, and password validation for authentication (Slice 1, specification sections 2.2, 3, 4).
// Pure functions: no I/O, no database, no clock.
//
// Result contract (approved): success is { ok: true, value }; failure is { ok: false, errors }.
// A failed result never carries a `value`, so a rejected or truncated secret cannot leak forward.
// Error messages describe the rule and never echo the submitted value.

export type ValidationField = 'name' | 'email' | 'password' | (string & {});

export interface ValidationError {
  readonly field: ValidationField;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly ValidationError[] };

const NAME_MAX_CHARACTERS = 100;
const EMAIL_MAX_CHARACTERS = 254;
const PASSWORD_MIN_CODE_POINTS = 8;
const PASSWORD_MAX_UTF8_BYTES = 72;

const plainObjectSchema = z.custom<Record<string, unknown>>(
  (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
);

function fail(field: ValidationField, message: string): ValidationResult<never> {
  return { ok: false, errors: [{ field, message }] };
}

function collectUnknownFieldErrors(
  obj: Record<string, unknown>,
  allowedFields: readonly string[],
): ValidationError[] {
  const allowed = new Set(allowedFields);
  return Object.keys(obj)
    .filter((key) => !allowed.has(key))
    .map((key) => ({ field: key, message: 'Unknown field is not allowed.' }));
}

/**
 * Trims a name, then checks it is 1 to 100 characters (code points), matching the database column.
 */
export function validateName(input: unknown): ValidationResult<string> {
  if (typeof input !== 'string') {
    return fail('name', 'Name must be a string.');
  }

  const name = input.trim();
  const length = [...name].length;
  if (length === 0) {
    return fail('name', 'Name is required.');
  }
  if (length > NAME_MAX_CHARACTERS) {
    return fail('name', `Name must be at most ${NAME_MAX_CHARACTERS} characters.`);
  }

  return { ok: true, value: name };
}

/**
 * Trims and lowercases an email, then checks it against the Slice 1 rules.
 * Length is counted in characters (code points), matching the database column.
 */
export function validateEmail(input: unknown): ValidationResult<string> {
  if (typeof input !== 'string') {
    return fail('email', 'Email must be a string.');
  }

  const email = input.trim().toLowerCase();

  if (email.length === 0) {
    return fail('email', 'Email is required.');
  }
  if ([...email].length > EMAIL_MAX_CHARACTERS) {
    return fail('email', `Email must be at most ${EMAIL_MAX_CHARACTERS} characters.`);
  }
  if (/\s/.test(email)) {
    return fail('email', 'Email must not contain whitespace.');
  }

  const atParts = email.split('@');
  if (atParts.length !== 2) {
    return fail('email', 'Email must contain exactly one "@".');
  }

  const [localPart, domain] = atParts as [string, string];
  if (localPart.length === 0) {
    return fail('email', 'Email must have a local part before "@".');
  }

  // Domain must contain a dot and no empty labels, which rules out "x@localhost", "x@.com" and "x@a..com".
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some((label) => label.length === 0)) {
    return fail('email', 'Email domain must contain a dot and no empty labels.');
  }

  return { ok: true, value: email };
}

/**
 * Checks a password without modifying it. Minimum is counted in code points; maximum is counted
 * in UTF-8 bytes, because bcrypt ignores bytes beyond 72. Oversized input is rejected, never truncated.
 */
export function validatePassword(input: unknown): ValidationResult<string> {
  if (typeof input !== 'string') {
    return fail('password', 'Password must be a string.');
  }

  if (input.trim().length === 0) {
    return fail('password', 'Password must not be empty or only whitespace.');
  }

  if ([...input].length < PASSWORD_MIN_CODE_POINTS) {
    return fail('password', `Password must be at least ${PASSWORD_MIN_CODE_POINTS} characters.`);
  }

  if (Buffer.byteLength(input, 'utf8') > PASSWORD_MAX_UTF8_BYTES) {
    return fail('password', `Password must be at most ${PASSWORD_MAX_UTF8_BYTES} bytes when encoded as UTF-8.`);
  }

  return { ok: true, value: input };
}

export interface RegisterInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

/**
 * Validates registration payload strictly: rejects unknown top-level fields (D-06)
 * and enforces name, email, and password rules.
 */
export function validateRegisterBody(input: unknown): ValidationResult<RegisterInput> {
  const parsed = plainObjectSchema.safeParse(input);
  if (!parsed.success) {
    return fail('body', 'Request body must be a JSON object.');
  }

  const obj = parsed.data;
  const errors: ValidationError[] = collectUnknownFieldErrors(obj, ['name', 'email', 'password']);

  const nameResult = validateName(obj.name);
  if (!nameResult.ok) errors.push(...nameResult.errors);

  const emailResult = validateEmail(obj.email);
  if (!emailResult.ok) errors.push(...emailResult.errors);

  const passwordResult = validatePassword(obj.password);
  if (!passwordResult.ok) errors.push(...passwordResult.errors);

  if (errors.length > 0 || !nameResult.ok || !emailResult.ok || !passwordResult.ok) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      name: nameResult.value,
      email: emailResult.value,
      password: passwordResult.value,
    },
  };
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

/**
 * Validates login payload strictly: rejects unknown top-level fields, normalises email,
 * and requires a non-empty string password without applying registration composition rules.
 */
export function validateLoginBody(input: unknown): ValidationResult<LoginInput> {
  const parsed = plainObjectSchema.safeParse(input);
  if (!parsed.success) {
    return fail('body', 'Request body must be a JSON object.');
  }

  const obj = parsed.data;
  const errors: ValidationError[] = collectUnknownFieldErrors(obj, ['email', 'password']);

  const emailResult = validateEmail(obj.email);
  if (!emailResult.ok) errors.push(...emailResult.errors);

  const rawPassword = obj.password;
  if (typeof rawPassword !== 'string') {
    errors.push({ field: 'password', message: 'Password must be a string.' });
  } else if (rawPassword.length === 0) {
    errors.push({ field: 'password', message: 'Password is required.' });
  }

  if (errors.length > 0 || !emailResult.ok || typeof rawPassword !== 'string' || rawPassword.length === 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      email: emailResult.value,
      password: rawPassword,
    },
  };
}
