import { z } from 'zod';

// Application configuration shape. Only the entry point reads environment variables;
// everything else receives this object by injection (decision D-32).

export const PRODUCTION_BCRYPT_COST = 12;
export const JWT_MIN_SECRET_BYTES = 32;
export const DEFAULT_JWT_EXPIRES_IN_SECONDS = 3600;

export interface LimiterConfig {
  readonly max: number;
  readonly windowMinutes: number;
}

export interface AppConfig {
  readonly bcryptCost: number;
  readonly jwt: {
    readonly secret: string;
    readonly expiresInSeconds: number;
  };
  readonly rateLimit: {
    readonly login: LimiterConfig;
    readonly registration: LimiterConfig;
  };
  readonly trustedProxies: readonly string[];
}

export interface ServerConfig {
  readonly port: number;
  readonly databaseUrl: string;
  readonly app: AppConfig;
}

/**
 * Ensures the JWT signing secret is at least 32 UTF-8 bytes without echoing it in errors (D-09).
 */
export function assertValidJwtSecret(secret: string | undefined): string {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('Configuration error: JWT_SECRET is required.');
  }
  if (Buffer.byteLength(secret, 'utf8') < JWT_MIN_SECRET_BYTES) {
    throw new Error(`Configuration error: JWT_SECRET must be at least ${JWT_MIN_SECRET_BYTES} UTF-8 bytes.`);
  }
  return secret;
}

const positiveInt = (defaultValue: number) =>
  z.preprocess(
    (v) => (v === undefined || v === '' ? defaultValue : Number(v)),
    z.number().int().positive(),
  );

const envSchema = z.object({
  PORT: z.preprocess(
    (v) => (v === undefined || v === '' ? 3000 : Number(v)),
    z.number().int().min(1).max(65535),
  ),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required.'),
  BCRYPT_COST: z.preprocess(
    (v) => (v === undefined || v === '' ? PRODUCTION_BCRYPT_COST : Number(v)),
    z.number().int().min(4).max(15),
  ),
  JWT_EXPIRES_IN_SECONDS: positiveInt(DEFAULT_JWT_EXPIRES_IN_SECONDS),
  LOGIN_RATE_LIMIT_MAX: positiveInt(5),
  LOGIN_RATE_LIMIT_WINDOW_MINUTES: positiveInt(15),
  REGISTRATION_RATE_LIMIT_MAX: positiveInt(5),
  REGISTRATION_RATE_LIMIT_WINDOW_MINUTES: positiveInt(60),
  TRUSTED_PROXIES: z.string().optional(),
});

const UNSAFE_PROXY_VALUES = new Set(['true', 'all', '*', '0.0.0.0/0', '::/0']);

/**
 * Resolves configured TRUSTED_PROXIES into an Express `trust proxy` setting (D-29).
 * - Empty: `false` (ignore forwarded headers; default for local development).
 * - Single positive integer 1..5 (e.g., `["1"]`): numeric hop count for a single reverse proxy (Render).
 * - Otherwise: explicit array of trusted proxy IPs/CIDRs/subnets.
 */
export function resolveExpressTrustProxy(
  trustedProxies: readonly string[],
): boolean | number | string[] {
  if (trustedProxies.length === 0) {
    return false;
  }
  if (trustedProxies.length === 1 && /^[1-5]$/.test(trustedProxies[0]!)) {
    return Number(trustedProxies[0]);
  }
  return [...trustedProxies];
}

/**
 * Parses and validates runtime configuration from environment variables (D-32, D-33).
 * Never includes secret values in thrown errors.
 */
export function loadConfigFromEnv(env: Record<string, string | undefined>): ServerConfig {
  const jwtSecret = assertValidJwtSecret(env.JWT_SECRET);

  const parsed = envSchema.safeParse({
    PORT: env.PORT,
    DATABASE_URL: env.DATABASE_URL,
    BCRYPT_COST: env.BCRYPT_COST,
    JWT_EXPIRES_IN_SECONDS: env.JWT_EXPIRES_IN_SECONDS,
    LOGIN_RATE_LIMIT_MAX: env.LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MINUTES: env.LOGIN_RATE_LIMIT_WINDOW_MINUTES,
    REGISTRATION_RATE_LIMIT_MAX: env.REGISTRATION_RATE_LIMIT_MAX,
    REGISTRATION_RATE_LIMIT_WINDOW_MINUTES: env.REGISTRATION_RATE_LIMIT_WINDOW_MINUTES,
    TRUSTED_PROXIES: env.TRUSTED_PROXIES,
  });

  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.') || 'env').join(', ');
    throw new Error(`Configuration error: invalid environment configuration for [${fields}].`);
  }

  const data = parsed.data;
  const trustedProxies = (data.TRUSTED_PROXIES ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  for (const entry of trustedProxies) {
    if (UNSAFE_PROXY_VALUES.has(entry.toLowerCase())) {
      throw new Error('Configuration error: TRUSTED_PROXIES must not be a blanket wildcard.');
    }
  }

  return {
    port: data.PORT,
    databaseUrl: data.DATABASE_URL,
    app: {
      bcryptCost: data.BCRYPT_COST,
      jwt: {
        secret: jwtSecret,
        expiresInSeconds: data.JWT_EXPIRES_IN_SECONDS,
      },
      rateLimit: {
        login: {
          max: data.LOGIN_RATE_LIMIT_MAX,
          windowMinutes: data.LOGIN_RATE_LIMIT_WINDOW_MINUTES,
        },
        registration: {
          max: data.REGISTRATION_RATE_LIMIT_MAX,
          windowMinutes: data.REGISTRATION_RATE_LIMIT_WINDOW_MINUTES,
        },
      },
      trustedProxies,
    },
  };
}
