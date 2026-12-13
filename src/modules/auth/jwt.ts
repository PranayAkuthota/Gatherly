import { SignJWT, jwtVerify } from 'jose';
import { assertValidJwtSecret, type AppConfig } from '../../config.js';
import { unauthenticatedError } from '../../lib/errors.js';

export type AuthRole = 'CUSTOMER' | 'ADMIN';

export interface AuthTokenPayload {
  readonly userId: string;
  readonly role: AuthRole;
}

export interface SignedTokenResult {
  readonly token: string;
  readonly expiresAt: string;
}

function encodeSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(assertValidJwtSecret(secret));
}

function isAuthRole(value: unknown): value is AuthRole {
  return value === 'CUSTOMER' || value === 'ADMIN';
}

/**
 * Signs an HS256 JWT containing only `sub`, `role`, `iat`, and `exp` (D-09, Spec section 6).
 */
export async function signAuthToken(
  payload: AuthTokenPayload,
  jwtConfig: AppConfig['jwt'],
): Promise<SignedTokenResult> {
  const key = encodeSecret(jwtConfig.secret);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expSeconds = nowSeconds + jwtConfig.expiresInSeconds;

  const token = await new SignJWT({ role: payload.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(expSeconds)
    .sign(key);

  return {
    token,
    expiresAt: new Date(expSeconds * 1000).toISOString(),
  };
}

/**
 * Verifies an HS256 JWT against an explicit algorithm allow-list and required claims (D-09).
 * Throws generic 401 UNAUTHENTICATED on any verification failure.
 */
export async function verifyAuthToken(token: string, secret: string): Promise<AuthTokenPayload> {
  const key = encodeSecret(secret);
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['HS256'],
      requiredClaims: ['sub', 'role', 'iat', 'exp'],
    });

    if (typeof payload.sub !== 'string' || payload.sub.length === 0 || !isAuthRole(payload.role)) {
      throw unauthenticatedError();
    }

    return {
      userId: payload.sub,
      role: payload.role,
    };
  } catch {
    throw unauthenticatedError();
  }
}
