import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  COOKIE_DOMAIN: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined)),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  SMS_PROVIDER: z.enum(['console']).default('console'),
});

export interface OtpPolicy {
  /** How long a code stays valid. */
  ttlMs: number;
  /** Wrong tries allowed per code. */
  maxAttempts: number;
  /** Minimum gap between two codes for the same phone. */
  resendCooldownMs: number;
  /** Codes allowed per phone within sendWindowMs. */
  maxSendsPerWindow: number;
  sendWindowMs: number;
}

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  host: string;
  logLevel: string;
  databaseUrl: string;
  authSecret: string;
  corsOrigins: string[];
  cookieDomain?: string;
  sessionTtlMs: number;
  smsProvider: 'console';
  otp: OtpPolicy;
}

export const DEFAULT_OTP_POLICY: OtpPolicy = {
  ttlMs: 5 * 60_000,
  maxAttempts: 5,
  resendCooldownMs: 30_000,
  maxSendsPerWindow: 5,
  sendWindowMs: 60 * 60_000,
};

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${problems.join('\n')}`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === 'production' && e.SMS_PROVIDER === 'console') {
    throw new Error(
      'SMS_PROVIDER=console prints OTPs to the log and is not allowed in production. Configure a real SMS provider.',
    );
  }
  return {
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.PORT,
    host: e.HOST,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    authSecret: e.AUTH_SECRET,
    corsOrigins: e.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    cookieDomain: e.COOKIE_DOMAIN,
    sessionTtlMs: e.SESSION_TTL_DAYS * 24 * 60 * 60_000,
    smsProvider: e.SMS_PROVIDER,
    otp: DEFAULT_OTP_POLICY,
  };
}
