// RED HARNESS ONLY. This is not a validator and must be replaced entirely during Green.
//
// It exists so that tests/unit/auth/validation.test.ts can load and execute. Every call returns
// a sentinel whose `ok` is neither `true` nor `false`, so every test fails on its first `ok`
// assertion. No test can pass against this file.

export type ValidationError = { field: 'email' | 'password'; message: string };

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ValidationError[] };

function notImplemented<T>(): ValidationResult<T> {
  return { ok: 'NOT_IMPLEMENTED' } as unknown as ValidationResult<T>;
}

export function validateEmail(_input: unknown): ValidationResult<string> {
  return notImplemented<string>();
}

export function validatePassword(_input: unknown): ValidationResult<string> {
  return notImplemented<string>();
}
