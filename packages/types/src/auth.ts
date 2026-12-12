import { z } from 'zod';
import { PERMISSIONS } from './permissions';
import { normalizeIndianMobile } from './phone';
import { ROLES } from './roles';

export const OTP_LENGTH = 6;

export const phoneSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeIndianMobile(value);
  if (!normalized) {
    ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit Indian mobile number' });
    return z.NEVER;
  }
  return normalized;
});

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Enter the ${OTP_LENGTH}-digit code`);

export const roleSchema = z.enum(ROLES);
export const permissionSchema = z.enum(PERMISSIONS);

export const requestOtpBodySchema = z.object({ phone: phoneSchema });
export type RequestOtpBody = z.input<typeof requestOtpBodySchema>;

export const requestOtpResponseSchema = z.object({
  message: z.string(),
  /** Seconds before the client may ask for another code. */
  retryAfterSeconds: z.number().int().nonnegative(),
});
export type RequestOtpResponse = z.infer<typeof requestOtpResponseSchema>;

export const verifyOtpBodySchema = z.object({
  phone: phoneSchema,
  code: otpCodeSchema,
  /** Required for staff roles (owner, front desk, teacher). */
  password: z.string().min(1).max(200).optional(),
});
export type VerifyOtpBody = z.input<typeof verifyOtpBodySchema>;

export const publicUserSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  phone: z.string(),
  role: roleSchema,
  isActive: z.boolean(),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

export const sessionResponseSchema = z.object({
  /** Opaque session token. Mobile apps keep it in secure storage; the web admin relies on the httpOnly cookie instead. */
  token: z.string(),
  expiresAt: z.string(),
  user: publicUserSchema,
  permissions: z.array(permissionSchema),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

export const meResponseSchema = z.object({
  user: publicUserSchema,
  permissions: z.array(permissionSchema),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const createUserBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: phoneSchema,
  role: roleSchema,
  /** Required when creating a staff account. */
  password: z.string().min(10, 'Use at least 10 characters').max(200).optional(),
});
export type CreateUserBody = z.input<typeof createUserBodySchema>;

export const listUsersResponseSchema = z.object({ users: z.array(publicUserSchema) });
export type ListUsersResponse = z.infer<typeof listUsersResponseSchema>;

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;
