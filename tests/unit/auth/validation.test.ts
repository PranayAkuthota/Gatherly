import { describe, it, expect } from 'vitest';
import { validateEmail, validatePassword } from '../../../src/modules/auth/validation.js';

// Contract under test (defined by these tests, implemented later):
//   validateEmail(input: unknown)    -> { ok: true; value: string } | { ok: false; errors: { field: 'email'; message: string }[] }
//   validatePassword(input: unknown) -> { ok: true; value: string } | { ok: false; errors: { field: 'password'; message: string }[] }
// Results are plain objects so these tests do not depend on a particular schema library.

const SECRET_PASSWORD_MARKER = 'short';

/** Builds a syntactically valid email of exactly `totalLength` characters. */
function emailOfLength(totalLength: number): string {
  // local(64) + '@' + domain; domain labels are each <= 63 characters.
  const local = 'a'.repeat(64);
  const domainLength = totalLength - local.length - 1;
  const labelA = 'x'.repeat(63);
  const labelB = 'y'.repeat(63);
  const labelC = 'z'.repeat(domainLength - labelA.length - labelB.length - 2);
  return `${local}@${labelA}.${labelB}.${labelC}`;
}

describe('T-UNIT-01: email validation', () => {
  it('01.01 normalises a valid email by trimming and lowercasing', () => {
    const result = validateEmail('  Alice@Example.COM ');
    expect(result).toEqual({ ok: true, value: 'alice@example.com' });
  });

  it('01.02 accepts a 254-character email surrounded by spaces, measured after trimming', () => {
    const address = emailOfLength(254);
    expect(address).toHaveLength(254);

    const result = validateEmail(`  ${address}  `);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(254);
  });

  it('01.03 rejects a 255-character email with an email field error', () => {
    const address = emailOfLength(255);
    expect(address).toHaveLength(255);

    const result = validateEmail(address);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContainEqual(expect.objectContaining({ field: 'email' }));
  });

  it.each(['alice@', 'alice', 'a b@x.com', '@x.com', 'alice@@x.com', 'alice@localhost'])(
    '01.04 rejects malformed email %j',
    (input) => {
      const result = validateEmail(input);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.errors).toContainEqual(expect.objectContaining({ field: 'email' }));
    },
  );

  it.each(['', '   '])('01.05 rejects empty or whitespace-only email %j', (input) => {
    const result = validateEmail(input);
    expect(result.ok).toBe(false);
  });

  it.each([42, null, ['a@b.co'], { e: 'a@b.co' }])(
    '01.06 rejects non-string email value %j without coercion',
    (input) => {
      const result = validateEmail(input);
      expect(result.ok).toBe(false);
    },
  );

  it('01.07 email error output does not echo the submitted value', () => {
    const submitted = 'alice@';
    const result = validateEmail(submitted);

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(submitted);
  });
});

describe('T-UNIT-01: password validation', () => {
  it('01.08 accepts exactly 8 characters', () => {
    const result = validatePassword('abcdefgh');
    expect(result.ok).toBe(true);
  });

  it('01.09 rejects 7 characters with a password field error', () => {
    const result = validatePassword('abcdefg');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContainEqual(expect.objectContaining({ field: 'password' }));
  });

  it('01.10 accepts exactly 72 bytes of ASCII', () => {
    const password = 'a'.repeat(72);
    expect(Buffer.byteLength(password, 'utf8')).toBe(72);

    const result = validatePassword(password);

    expect(result.ok).toBe(true);
  });

  it('01.11 rejects 73 bytes and never produces a truncated value', () => {
    const password = 'a'.repeat(73);
    expect(Buffer.byteLength(password, 'utf8')).toBe(73);

    const result = validatePassword(password);

    expect(result.ok).toBe(false);
    // A rejected result must not carry a (possibly truncated) value forward.
    expect('value' in result).toBe(false);
  });

  it('01.12 counts UTF-8 bytes, not characters, for the maximum', () => {
    const fourByteEmoji = '😀';
    expect(Buffer.byteLength(fourByteEmoji, 'utf8')).toBe(4);

    const eighteen = fourByteEmoji.repeat(18); // 18 characters, 72 bytes
    const nineteen = fourByteEmoji.repeat(19); // 19 characters, 76 bytes
    expect(Buffer.byteLength(eighteen, 'utf8')).toBe(72);
    expect(Buffer.byteLength(nineteen, 'utf8')).toBe(76);

    expect(validatePassword(eighteen).ok).toBe(true);
    expect(validatePassword(nineteen).ok).toBe(false);
  });

  it('01.13 measures minimum in code points and maximum in bytes', () => {
    const eightCodePoints = 'pässwörd'; // 8 code points, 10 bytes
    const sevenCodePoints = 'pässwör'; // 7 code points, 9 bytes
    expect([...eightCodePoints]).toHaveLength(8);
    expect(Buffer.byteLength(eightCodePoints, 'utf8')).toBe(10);
    expect([...sevenCodePoints]).toHaveLength(7);

    expect(validatePassword(eightCodePoints).ok).toBe(true);
    expect(validatePassword(sevenCodePoints).ok).toBe(false);
  });

  it('01.14 stores the password exactly as provided, without trimming', () => {
    const password = '  abcdefgh  ';

    const result = validatePassword(password);

    expect(result).toEqual({ ok: true, value: password });
  });

  it('01.15 rejects a whitespace-only password of eight spaces', () => {
    const result = validatePassword('        ');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContainEqual(expect.objectContaining({ field: 'password' }));
  });

  it.each([12345678, ['abcdefgh'], null])('01.16 rejects non-string password value %j', (input) => {
    const result = validatePassword(input);
    expect(result.ok).toBe(false);
  });

  it('01.17 rejects a missing password', () => {
    const result = validatePassword(undefined);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContainEqual(expect.objectContaining({ field: 'password' }));
  });

  it('01.18 password error output does not echo the submitted value', () => {
    const result = validatePassword(SECRET_PASSWORD_MARKER);

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(SECRET_PASSWORD_MARKER);
  });
});
