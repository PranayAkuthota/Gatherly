// Email and password validation for registration (Slice 1, specification sections 3 and 4).
// Pure functions: no I/O, no database, no clock.
//
// Result contract (approved): success is { ok: true, value }; failure is { ok: false, errors }.
// A failed result never carries a `value`, so a rejected or truncated secret cannot leak forward.
// Error messages describe the rule and never echo the submitted value.

export type ValidationField = 'email' | 'password';

export interface ValidationError {
  readonly field: ValidationField;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly ValidationError[] };

const EMAIL_MAX_CHARACTERS = 254;
const PASSWORD_MIN_CODE_POINTS = 8;
const PASSWORD_MAX_UTF8_BYTES = 72;

function fail(field: ValidationField, message: string): ValidationResult<never> {
  return { ok: false, errors: [{ field, message }] };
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
