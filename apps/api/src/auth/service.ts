import {
  isStaffRole,
  maskPhone,
  type Permission,
  type PublicUser,
  type RequestOtpResponse,
} from '@coaching/types';
import type { FastifyBaseLogger } from 'fastify';
import type { OtpPolicy, ReviewLogin } from '../config';
import { AppError } from '../errors';
import type { Repositories, UserRecord } from '../repositories/types';
import type { SmsProvider } from '../notify/providers';
import {
  generateOtp,
  generateSessionToken,
  hashOtp,
  hashSessionToken,
  verifyOtpHash,
  verifyPassword,
} from './crypto';
import type { PermissionService } from './permissions';

export interface AuthServiceDeps {
  repos: Repositories;
  sms: SmsProvider;
  permissions: PermissionService;
  secret: string;
  otp: OtpPolicy;
  /** Store reviewers' demo numbers, which use a fixed code and get no SMS. */
  reviewLogin?: ReviewLogin;
  sessionTtlMs: number;
  now: () => Date;
  log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
}

export interface AuthContext {
  user: UserRecord;
  permissions: Permission[];
}

const REQUEST_MESSAGE = 'If this number is registered, we have sent a code to it.';
const INVALID_MESSAGE = 'The code or password is wrong, or the code has expired.';

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    isActive: user.isActive,
  };
}

export class AuthService {
  constructor(private readonly deps: AuthServiceDeps) {}

  /**
   * Issues a code. The response, the rate limits and the stored row are the
   * same whether or not the phone belongs to a user, so the endpoint does not
   * reveal which numbers are registered. Only real, active users get an SMS.
   */
  async requestOtp(phone: string, requestIp: string | null): Promise<RequestOtpResponse> {
    const { repos, otp, now: clock } = this.deps;
    const now = clock();

    const recent = await repos.otps.listCreatedSince(
      phone,
      new Date(now.getTime() - otp.sendWindowMs),
    );
    const last = recent.at(-1);
    if (last && now.getTime() - last.getTime() < otp.resendCooldownMs) {
      const wait = Math.ceil((otp.resendCooldownMs - (now.getTime() - last.getTime())) / 1000);
      throw new AppError(
        429,
        'rate_limited',
        `Please wait ${wait} seconds before asking for a new code.`,
        undefined,
        wait,
      );
    }
    const oldest = recent[0];
    if (oldest && recent.length >= otp.maxSendsPerWindow) {
      const wait = Math.ceil((otp.sendWindowMs - (now.getTime() - oldest.getTime())) / 1000);
      throw new AppError(
        429,
        'rate_limited',
        'Too many codes requested for this number. Try again later.',
        undefined,
        wait,
      );
    }

    const review = this.deps.reviewLogin?.phones.includes(phone) ? this.deps.reviewLogin : null;
    const code = review ? review.code : generateOtp();
    await repos.otps.consumeAllForPhone(phone, now);
    await repos.otps.create({
      phone,
      codeHash: hashOtp(this.deps.secret, phone, code),
      expiresAt: new Date(now.getTime() + otp.ttlMs),
      requestIp,
      createdAt: now,
    });

    const user = await repos.users.findByPhone(phone);
    if (review) {
      this.deps.log.warn({ phone: maskPhone(phone) }, 'Review sign-in code issued; no SMS sent');
    } else if (user?.isActive) {
      try {
        await this.deps.sms.sendOtp(phone, code);
      } catch (error) {
        this.deps.log.error({ err: error, phone: maskPhone(phone) }, 'Sending OTP failed');
        throw new AppError(
          503,
          'sms_unavailable',
          'We could not send the code. Please try again in a minute.',
        );
      }
    } else {
      this.deps.log.info(
        { phone: maskPhone(phone) },
        'OTP requested for an unknown or inactive number',
      );
    }

    return { message: REQUEST_MESSAGE, retryAfterSeconds: Math.ceil(otp.resendCooldownMs / 1000) };
  }

  async verifyOtp(
    input: { phone: string; code: string; password?: string },
    meta: { userAgent: string | null },
  ) {
    const { repos, otp: policy, now: clock } = this.deps;
    const now = clock();
    const invalid = () => new AppError(401, 'invalid_credentials', INVALID_MESSAGE);

    const otp = await repos.otps.findLatestUsable(input.phone, now);
    if (!otp) throw invalid();

    if (!(await repos.otps.tryUseAttempt(otp.id, policy.maxAttempts))) {
      throw new AppError(429, 'too_many_attempts', 'Too many wrong tries. Ask for a new code.');
    }
    if (!verifyOtpHash(this.deps.secret, input.phone, input.code, otp.codeHash)) throw invalid();

    const user = await repos.users.findByPhone(input.phone);
    if (!user?.isActive) throw invalid();

    if (isStaffRole(user.role)) {
      const ok =
        !!user.passwordHash &&
        !!input.password &&
        (await verifyPassword(input.password, user.passwordHash));
      if (!ok) throw invalid();
    }

    if (!(await repos.otps.markConsumed(otp.id, now))) throw invalid();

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
      user: toPublicUser(user),
      permissions: await this.deps.permissions.forRole(user.role),
    };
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
