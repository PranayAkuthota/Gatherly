import { describe, it, expect } from 'vitest';
import {
  validateName,
  validateRegisterBody,
  validateLoginBody,
} from '../../../src/modules/auth/validation.js';

describe('name validation', () => {
  it('trims valid names and preserves inner spaces', () => {
    expect(validateName('  Alice   Smith  ')).toEqual({ ok: true, value: 'Alice   Smith' });
  });

  it('accepts 1-character and 100-code-point names after trimming', () => {
    expect(validateName(' A ')).toEqual({ ok: true, value: 'A' });
    const hundred = 'é'.repeat(100);
    expect(validateName(`  ${hundred}  `)).toEqual({ ok: true, value: hundred });
  });

  it('rejects empty, whitespace-only, and 101-code-point names', () => {
    expect(validateName('')).toMatchObject({ ok: false, errors: [{ field: 'name' }] });
    expect(validateName('   \t\n  ')).toMatchObject({ ok: false, errors: [{ field: 'name' }] });
    expect(validateName('a'.repeat(101))).toMatchObject({ ok: false, errors: [{ field: 'name' }] });
  });

  it.each([123, null, undefined, ['Alice'], { name: 'Alice' }])(
    'rejects non-string name %j without coercion',
    (input) => {
      const result = validateName(input);
      expect(result.ok).toBe(false);
    },
  );

  it('does not echo submitted value in error output', () => {
    const secret = 'long-secret-name-'.repeat(10);
    const result = validateName(secret);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('long-secret-name');
  });
});

describe('register body validation', () => {
  it('validates and normalizes name, email, and preserves password verbatim', () => {
    const result = validateRegisterBody({
      name: '  Alice  ',
      email: '  ALICE@Example.COM ',
      password: '  s3cretPass  ',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Alice',
        email: 'alice@example.com',
        password: '  s3cretPass  ',
      },
    });
  });

  it('rejects unknown top-level fields including role (mass-assignment defence)', () => {
    const result = validateRegisterBody({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'password123',
      role: 'ADMIN',
      extra: 'unexpected-value',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const fields = result.errors.map((e) => e.field);
      expect(fields).toContain('role');
      expect(fields).toContain('extra');
      expect(JSON.stringify(result)).not.toContain('ADMIN');
      expect(JSON.stringify(result)).not.toContain('unexpected-value');
    }
  });

  it.each([null, [], 'string', 42])('rejects non-object body %j', (body) => {
    const result = validateRegisterBody(body);
    expect(result.ok).toBe(false);
  });

  it('reports all invalid fields together without echoing password', () => {
    const result = validateRegisterBody({
      name: '',
      email: 'bad-email',
      password: 'tiny',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => e.field)).toEqual(
        expect.arrayContaining(['name', 'email', 'password']),
      );
      expect(JSON.stringify(result)).not.toContain('tiny');
      expect(JSON.stringify(result)).not.toContain('bad-email');
    }
  });
});

describe('login body validation', () => {
  it('normalizes email and accepts any non-empty string password regardless of length', () => {
    const result = validateLoginBody({
      email: '  BOB@Example.COM  ',
      password: 'x',
    });
    expect(result).toEqual({
      ok: true,
      value: {
        email: 'bob@example.com',
        password: 'x',
      },
    });
  });

  it('accepts whitespace password on login (compared against hash rather than rejected by registration policy)', () => {
    const result = validateLoginBody({
      email: 'bob@example.com',
      password: '   ',
    });
    expect(result.ok).toBe(true);
  });

  it('rejects empty string, missing, or non-string password', () => {
    expect(validateLoginBody({ email: 'bob@example.com', password: '' }).ok).toBe(false);
    expect(validateLoginBody({ email: 'bob@example.com' }).ok).toBe(false);
    expect(validateLoginBody({ email: 'bob@example.com', password: 12345678 }).ok).toBe(false);
  });

  it('rejects unknown top-level fields on login', () => {
    const result = validateLoginBody({
      email: 'bob@example.com',
      password: 'password123',
      rememberMe: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContainEqual(expect.objectContaining({ field: 'rememberMe' }));
    }
  });
});
