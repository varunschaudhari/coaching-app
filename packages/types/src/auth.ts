import { z } from 'zod';
import { PERMISSIONS } from './permissions';
import { normalizeIndianMobile } from './phone';
import { ROLES } from './roles';

export const phoneSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeIndianMobile(value);
  if (!normalized) {
    ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit Indian mobile number' });
    return z.NEVER;
  }
  return normalized;
});

export const roleSchema = z.enum(ROLES);
export const permissionSchema = z.enum(PERMISSIONS);

/** Shortest password a person may choose. App-made one-time passwords are longer. */
export const MIN_PASSWORD_LENGTH = 8;

export const loginBodySchema = z.object({
  phone: phoneSchema,
  password: z.string().min(1, 'Enter your password').max(200),
});
export type LoginBody = z.input<typeof loginBodySchema>;

export const newPasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
  .max(200, 'Use at most 200 characters')
  .refine((v) => v.trim().length === v.length, 'Remove spaces at the start or end')
  .refine((v) => !/^\d+$/.test(v), 'Mix in some letters, not only numbers');

export const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(200),
    newPassword: newPasswordSchema,
  })
  .refine((b) => b.currentPassword !== b.newPassword, {
    path: ['newPassword'],
    message: 'Pick a password different from the current one',
  });
export type ChangePasswordBody = z.input<typeof changePasswordBodySchema>;

export const publicUserSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  phone: z.string(),
  role: roleSchema,
  isActive: z.boolean(),
  /** True until the person replaces the one-time password an admin gave them. */
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().nullable(),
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

/** Staff accounts are added here; students and parents come in through the admission form. */
export const createUserBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(120),
    phone: phoneSchema,
    role: roleSchema,
    /** Centres a front desk or teacher account works at; empty means every centre. */
    centreIds: z.array(z.number().int().positive()).max(50).optional(),
  })
  .strict(); // The app makes the first password; a password sent here is refused.
export type CreateUserBody = z.input<typeof createUserBodySchema>;

export const updateUserBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(120).optional(),
    phone: phoneSchema.optional(),
    role: roleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, 'Nothing to change');
export type UpdateUserBody = z.input<typeof updateUserBodySchema>;

/** The app-made password is in this response only; it is never stored or shown again. */
export const userWithPasswordResponseSchema = z.object({
  user: publicUserSchema,
  oneTimePassword: z.string(),
});
export type UserWithPasswordResponse = z.infer<typeof userWithPasswordResponseSchema>;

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
