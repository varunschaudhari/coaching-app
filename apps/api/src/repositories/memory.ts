import { DEFAULT_ROLE_PERMISSIONS, ROLES } from '@coaching/types';
import {
  PhoneTakenError,
  type OtpRecord,
  type Repositories,
  type SessionRecord,
  type UserRecord,
} from './types';

/**
 * In-memory repositories for tests. They follow the same rules as the
 * MySQL ones (unique phone, atomic attempt counting, single use codes).
 */
export function createMemoryRepositories(
  rolePermissions: Array<{ role: string; permission: string }> = ROLES.flatMap((role) =>
    DEFAULT_ROLE_PERMISSIONS[role].map((permission) => ({ role, permission })),
  ),
) {
  const userRows: UserRecord[] = [];
  const otpRows: OtpRecord[] = [];
  const sessionRows: SessionRecord[] = [];
  let nextId = 1;

  const repos: Repositories = {
    users: {
      async findByPhone(phone) {
        return userRows.find((u) => u.phone === phone) ?? null;
      },
      async findById(id) {
        return userRows.find((u) => u.id === id) ?? null;
      },
      async list() {
        return [...userRows].sort((a, b) => a.name.localeCompare(b.name));
      },
      async create(input) {
        if (userRows.some((u) => u.phone === input.phone)) throw new PhoneTakenError();
        const user: UserRecord = { ...input, id: nextId++, isActive: true };
        userRows.push(user);
        return user;
      },
    },
    otps: {
      async create(input) {
        otpRows.push({
          id: nextId++,
          phone: input.phone,
          codeHash: input.codeHash,
          expiresAt: input.expiresAt,
          createdAt: input.createdAt,
          attempts: 0,
          consumedAt: null,
        });
      },
      async listCreatedSince(phone, since) {
        return otpRows
          .filter((o) => o.phone === phone && o.createdAt >= since)
          .map((o) => o.createdAt)
          .sort((a, b) => a.getTime() - b.getTime());
      },
      async findLatestUsable(phone, now) {
        const usable = otpRows.filter(
          (o) => o.phone === phone && !o.consumedAt && o.expiresAt > now,
        );
        return usable.at(-1) ?? null;
      },
      async tryUseAttempt(id, maxAttempts) {
        const otp = otpRows.find((o) => o.id === id);
        if (!otp || otp.attempts >= maxAttempts) return false;
        otp.attempts += 1;
        return true;
      },
      async markConsumed(id, at) {
        const otp = otpRows.find((o) => o.id === id);
        if (!otp || otp.consumedAt) return false;
        otp.consumedAt = at;
        return true;
      },
      async consumeAllForPhone(phone, at) {
        for (const otp of otpRows) if (otp.phone === phone && !otp.consumedAt) otp.consumedAt = at;
      },
    },
    sessions: {
      async create(input) {
        sessionRows.push({
          id: nextId++,
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        });
      },
      async findByTokenHash(tokenHash) {
        return sessionRows.find((s) => s.tokenHash === tokenHash) ?? null;
      },
      async deleteByTokenHash(tokenHash) {
        const i = sessionRows.findIndex((s) => s.tokenHash === tokenHash);
        if (i >= 0) sessionRows.splice(i, 1);
      },
    },
    permissions: {
      async listAll() {
        return rolePermissions;
      },
    },
  };

  return { repos, tables: { users: userRows, otps: otpRows, sessions: sessionRows } };
}
