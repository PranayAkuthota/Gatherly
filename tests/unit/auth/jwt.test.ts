import { describe, it, expect } from 'vitest';
import { SignJWT } from 'jose';
import { signAuthToken, verifyAuthToken } from '../../../src/modules/auth/jwt.js';

const SECRET = 'unit-test-jwt-secret-that-is-over-32-bytes';
const OTHER_SECRET = 'different-unit-test-jwt-secret-over-32-bytes';

describe('JWT signing and verification (D-09, D-34)', () => {
  it('signs HS256 token with only sub, role, iat, exp claims and returns expiresAt ISO UTC', async () => {
    const { token, expiresAt } = await signAuthToken(
      { userId: '11111111-1111-1111-1111-111111111111', role: 'CUSTOMER' },
      { secret: SECRET, expiresInSeconds: 3600 },
    );

    expect(expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const [headerB64, payloadB64] = token.split('.');
    const header = JSON.parse(Buffer.from(headerB64!, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(payloadB64!, 'base64url').toString('utf8'));

    expect(header).toEqual({ alg: 'HS256' });
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'role', 'sub']);
    expect(payload.sub).toBe('11111111-1111-1111-1111-111111111111');
    expect(payload.role).toBe('CUSTOMER');
    expect(payload.exp - payload.iat).toBe(3600);

    const verified = await verifyAuthToken(token, SECRET);
    expect(verified).toEqual({
      userId: '11111111-1111-1111-1111-111111111111',
      role: 'CUSTOMER',
    });
  });

  it('rejects expired tokens signed with past exp (D-34, no sleeps)', async () => {
    const key = new TextEncoder().encode(SECRET);
    const pastExp = Math.floor(Date.now() / 1000) - 60;
    const expiredToken = await new SignJWT({ role: 'CUSTOMER' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('11111111-1111-1111-1111-111111111111')
      .setIssuedAt(pastExp - 3600)
      .setExpirationTime(pastExp)
      .sign(key);

    await expect(verifyAuthToken(expiredToken, SECRET)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('rejects alg: none tokens', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        sub: '11111111-1111-1111-1111-111111111111',
        role: 'ADMIN',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString('base64url');
    const unsignedToken = `${header}.${payload}.`;

    await expect(verifyAuthToken(unsignedToken, SECRET)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('rejects tokens signed with a different secret', async () => {
    const { token } = await signAuthToken(
      { userId: '11111111-1111-1111-1111-111111111111', role: 'ADMIN' },
      { secret: OTHER_SECRET, expiresInSeconds: 3600 },
    );

    await expect(verifyAuthToken(token, SECRET)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('rejects tokens missing required claims (sub or role)', async () => {
    const key = new TextEncoder().encode(SECRET);
    const missingRole = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('11111111-1111-1111-1111-111111111111')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);

    const missingSub = await new SignJWT({ role: 'CUSTOMER' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);

    await expect(verifyAuthToken(missingRole, SECRET)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
    await expect(verifyAuthToken(missingSub, SECRET)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });
  });
});
