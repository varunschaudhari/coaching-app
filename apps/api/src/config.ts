import { normalizeIndianMobile, OTP_LENGTH } from '@coaching/types';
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
  SMS_PROVIDER: z.enum(['console', 'msg91']).default('console'),
  WHATSAPP_PROVIDER: z.enum(['console', 'msg91']).default('console'),
  PUSH_PROVIDER: z.enum(['console', 'expo']).default('console'),
  MSG91_AUTH_KEY: z.string().optional(),
  /** DLT-approved flow (template) ids from the MSG91 panel. */
  MSG91_OTP_TEMPLATE_ID: z.string().optional(),
  MSG91_SMS_TEMPLATE_ID: z.string().optional(),
  /** The WhatsApp Business number connected in MSG91, digits only with country code. */
  MSG91_WHATSAPP_NUMBER: z.string().optional(),
  EXPO_ACCESS_TOKEN: z.string().optional(),
  /** Where uploaded files are kept; must be outside public_html on cPanel. */
  UPLOAD_DIR: z.string().default('./uploads'),
  /** Public address of this API, used in signed file links and payment callbacks. */
  PUBLIC_API_URL: z.string().default('http://localhost:3000'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  /** VdoCipher API secret, for DRM-protected recorded lectures. YouTube needs nothing. */
  VDOCIPHER_API_SECRET: z.string().optional(),
  /**
   * For App Store and Play Store review only: these numbers sign in with REVIEW_LOGIN_CODE and
   * get no SMS. Point them at demo accounts and remove both once the apps are approved.
   */
  REVIEW_LOGIN_PHONES: z.string().optional(),
  REVIEW_LOGIN_CODE: z.string().optional(),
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
  smsProvider: 'console' | 'msg91';
  whatsappProvider: 'console' | 'msg91';
  pushProvider: 'console' | 'expo';
  msg91: {
    authKey?: string;
    otpTemplateId?: string;
    smsTemplateId?: string;
    whatsappNumber?: string;
  };
  expoAccessToken?: string;
  uploadDir: string;
  publicApiUrl: string;
  razorpay: { keyId?: string; keySecret?: string; webhookSecret?: string };
  vdocipher: { apiSecret?: string };
  otp: OtpPolicy;
  /** Fixed sign-in code for store reviewers' demo numbers; empty when not set. */
  reviewLogin?: ReviewLogin;
}

export interface ReviewLogin {
  phones: string[];
  code: string;
}

function parseReviewLogin(phones?: string, code?: string): ReviewLogin | undefined {
  const list = (phones ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!list.length && !code) return undefined;
  if (!list.length || !code) {
    throw new Error('Set both REVIEW_LOGIN_PHONES and REVIEW_LOGIN_CODE, or neither.');
  }
  if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(code) || /^(\d)\1+$/.test(code)) {
    throw new Error(`REVIEW_LOGIN_CODE must be ${OTP_LENGTH} digits and not all the same.`);
  }
  const normalized = list.map((p) => {
    const n = normalizeIndianMobile(p);
    if (!n) throw new Error(`REVIEW_LOGIN_PHONES has a number that is not a mobile: ${p}`);
    return n;
  });
  return { phones: normalized, code };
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
  const usesMsg91 = e.SMS_PROVIDER === 'msg91' || e.WHATSAPP_PROVIDER === 'msg91';
  if (usesMsg91 && !e.MSG91_AUTH_KEY) {
    throw new Error('MSG91_AUTH_KEY is required when SMS_PROVIDER or WHATSAPP_PROVIDER is msg91.');
  }
  if (e.SMS_PROVIDER === 'msg91' && !e.MSG91_OTP_TEMPLATE_ID) {
    throw new Error('MSG91_OTP_TEMPLATE_ID is required when SMS_PROVIDER is msg91.');
  }
  if (e.WHATSAPP_PROVIDER === 'msg91' && !e.MSG91_WHATSAPP_NUMBER) {
    throw new Error('MSG91_WHATSAPP_NUMBER is required when WHATSAPP_PROVIDER is msg91.');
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
    whatsappProvider: e.WHATSAPP_PROVIDER,
    pushProvider: e.PUSH_PROVIDER,
    msg91: {
      authKey: e.MSG91_AUTH_KEY,
      otpTemplateId: e.MSG91_OTP_TEMPLATE_ID,
      smsTemplateId: e.MSG91_SMS_TEMPLATE_ID,
      whatsappNumber: e.MSG91_WHATSAPP_NUMBER,
    },
    expoAccessToken: e.EXPO_ACCESS_TOKEN,
    uploadDir: e.UPLOAD_DIR,
    publicApiUrl: e.PUBLIC_API_URL.replace(/\/+$/, ''),
    razorpay: {
      keyId: e.RAZORPAY_KEY_ID,
      keySecret: e.RAZORPAY_KEY_SECRET,
      webhookSecret: e.RAZORPAY_WEBHOOK_SECRET,
    },
    vdocipher: { apiSecret: e.VDOCIPHER_API_SECRET || undefined },
    otp: DEFAULT_OTP_POLICY,
    reviewLogin: parseReviewLogin(e.REVIEW_LOGIN_PHONES, e.REVIEW_LOGIN_CODE),
  };
}
