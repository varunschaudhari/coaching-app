import { maskPhone, type Permission, type PublicUser } from '@coaching/types';
import type { FastifyBaseLogger } from 'fastify';
import type { LoginPolicy } from '../config';
import { AppError } from '../errors';
import type {
  LoginAttemptRepository,
  LoginScope,
  Repositories,
  UserRecord,
} from '../repositories/types';
import {
  burnPasswordCheck,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from './crypto';
import type { PermissionService } from './permissions';

export interface AuthServiceDeps {
  repos: Repositories;
  permissions: PermissionService;
  login: LoginPolicy;
  sessionTtlMs: number;
  now: () => Date;
  log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
}

export interface AuthContext {
  user: UserRecord;
  permissions: Permission[];
}

const INVALID_MESSAGE = 'The mobile number or password is wrong.';

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
  };
}

/**
 * Throws 429 when a phone or an IP address has too many recent failed tries. The scholarship
 * test page uses it too, with its own scope, so the two counts never mix.
 */
export async function checkLoginRate(
  attempts: LoginAttemptRepository,
  policy: LoginPolicy,
  scope: LoginScope,
  phone: string,
  ip: string | null,
  now: Date,
) {
  const since = new Date(now.getTime() - policy.windowMs);
  const wait = Math.ceil(policy.windowMs / 1000);
  const byPhone = await attempts.countFailures(scope, 'phone', phone, since);
  if (byPhone >= policy.maxFailuresPerPhone) {
    throw new AppError(
      429,
      'too_many_attempts',
      'Too many wrong tries for this number. Wait 15 minutes, or ask the office to reset your password.',
      undefined,
      wait,
    );
  }
  if (!ip) return;
  const byIp = await attempts.countFailures(scope, 'ip', ip, since);
  if (byIp >= policy.maxFailuresPerIp) {
    throw new AppError(
      429,
      'too_many_attempts',
      'Too many wrong tries from this network. Try again in 15 minutes.',
      undefined,
      wait,
    );
  }
}

/** A password must not be built from the person's own mobile number. */
export function containsPhone(password: string, phone: string): boolean {
  const last10 = phone.replace(/\D/g, '').slice(-10);
  return last10.length === 10 && password.replace(/\D/g, '').includes(last10);
}

export class AuthService {
  constructor(private readonly deps: AuthServiceDeps) {}

  /**
   * Signs in with mobile number and password. Unknown numbers, inactive accounts, accounts with
   * no password yet and wrong passwords all get the same answer after the same amount of work,
   * so the endpoint does not reveal which numbers are registered.
   */
  async login(
    input: { phone: string; password: string },
    meta: { userAgent: string | null; ip: string | null },
  ) {
    const { repos, now: clock } = this.deps;
    const now = clock();
    await checkLoginRate(repos.loginAttempts, this.deps.login, 'app', input.phone, meta.ip, now);

    const user = await repos.users.findByPhone(input.phone);
    let ok = false;
    if (user?.passwordHash) {
      ok = await verifyPassword(input.password, user.passwordHash);
    } else {
      await burnPasswordCheck(input.password);
    }
    ok = ok && !!user?.isActive;

    await repos.loginAttempts.record({
      scope: 'app',
      phone: input.phone,
      ip: meta.ip,
      success: ok,
      createdAt: now,
    });
    if (!ok || !user) {
      this.deps.log.info({ phone: maskPhone(input.phone) }, 'Failed sign-in');
      throw new AppError(401, 'invalid_credentials', INVALID_MESSAGE);
    }
    await repos.loginAttempts.clearFailures('app', input.phone);
    await repos.users.update(user.id, { lastLoginAt: now });

    const token = generateSessionToken();
    const expiresAt = new Date(now.getTime() + this.deps.sessionTtlMs);
    await repos.sessions.create({
      userId: user.id,
      tokenHash: hashSessionToken(token),
      expiresAt,
      userAgent: meta.userAgent?.slice(0, 255) ?? null,
    });

    return {
      token,
      expiresAt,
      user: toPublicUser({ ...user, lastLoginAt: now }),
      permissions: await this.deps.permissions.forRole(user.role),
    };
  }

  /**
   * Replaces the signed-in person's password: at first sign-in, to replace the one-time
   * password, or later from their profile. Their other sessions are signed out.
   */
  async changePassword(
    ctx: AuthContext & { token: string },
    input: { currentPassword: string; newPassword: string },
  ) {
    const { repos, now } = this.deps;
    const { user } = ctx;
    const ok =
      !!user.passwordHash && (await verifyPassword(input.currentPassword, user.passwordHash));
    if (!ok) {
      throw new AppError(400, 'validation_error', 'Your current password is wrong.', [
        { path: 'currentPassword', message: 'This is not your current password' },
      ]);
    }
    if (containsPhone(input.newPassword, user.phone)) {
      throw new AppError(
        400,
        'validation_error',
        'Do not use your mobile number in your password.',
        [{ path: 'newPassword', message: 'Do not use your mobile number' }],
      );
    }
    await repos.users.update(user.id, {
      passwordHash: await hashPassword(input.newPassword),
      mustChangePassword: false,
      passwordChangedAt: now(),
    });
    await repos.sessions.deleteForUser(user.id, hashSessionToken(ctx.token));
    const fresh = await repos.users.findById(user.id);
    return { user: toPublicUser(fresh!), permissions: ctx.permissions };
  }

  /** Returns the signed-in user for a session token, or null. */
  async authenticate(token: string): Promise<AuthContext | null> {
    const { repos, now } = this.deps;
    const session = await repos.sessions.findByTokenHash(hashSessionToken(token));
    if (!session) return null;
    if (session.expiresAt <= now()) {
      await repos.sessions.deleteByTokenHash(session.tokenHash);
      return null;
    }
    const user = await repos.users.findById(session.userId);
    if (!user?.isActive) return null;
    return { user, permissions: await this.deps.permissions.forRole(user.role) };
  }

  async logout(token: string): Promise<void> {
    await this.deps.repos.sessions.deleteByTokenHash(hashSessionToken(token));
  }
}
