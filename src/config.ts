// Application configuration shape. Only the entry point (not yet written) reads environment variables;
// everything else receives this object by injection (decision D-32).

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
