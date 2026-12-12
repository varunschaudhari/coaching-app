import { DEFAULT_ROLE_PERMISSIONS, ROLES } from '@coaching/types';
import {
  PhoneTakenError,
  type LoginScope,
  type Repositories,
  type SessionRecord,
  type UserRecord,
} from './types';

/**
 * In-memory repositories for tests. They follow the same rules as the
 * MySQL ones (unique phone, failed sign-ins counted per phone and per IP).
 */
export function createMemoryRepositories(
  rolePermissions: Array<{ role: string; permission: string }> = ROLES.flatMap((role) =>
    DEFAULT_ROLE_PERMISSIONS[role].map((permission) => ({ role, permission })),
  ),
) {
  const userRows: UserRecord[] = [];
  const attemptRows: Array<{
    scope: LoginScope;
    phone: string;
    ip: string | null;
    success: boolean;
    createdAt: Date;
  }> = [];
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
        const user: UserRecord = { ...input, id: nextId++, isActive: true, lastLoginAt: null };
        userRows.push(user);
        return user;
      },
      async update(id, patch) {
        const user = userRows.find((u) => u.id === id);
        if (!user) return;
        if (patch.phone && userRows.some((u) => u.id !== id && u.phone === patch.phone)) {
          throw new PhoneTakenError();
        }
        const { passwordChangedAt: _changedAt, ...rest } = patch;
        Object.assign(user, rest);
      },
    },
    loginAttempts: {
      async record(input) {
        attemptRows.push({ ...input });
      },
      async countFailures(scope, by, value, since) {
        return attemptRows.filter(
          (a) => a.scope === scope && !a.success && a[by] === value && a.createdAt >= since,
        ).length;
      },
      async clearFailures(scope, phone) {
        for (let i = attemptRows.length - 1; i >= 0; i--) {
          const a = attemptRows[i]!;
          if (a.scope === scope && a.phone === phone && !a.success) attemptRows.splice(i, 1);
        }
      },
      async prune(before) {
        const old = attemptRows.filter((a) => a.createdAt < before).length;
        for (let i = attemptRows.length - 1; i >= 0; i--) {
          if (attemptRows[i]!.createdAt < before) attemptRows.splice(i, 1);
        }
        return old;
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
      async deleteForUser(userId, keepTokenHash) {
        for (let i = sessionRows.length - 1; i >= 0; i--) {
          const row = sessionRows[i]!;
          if (row.userId === userId && row.tokenHash !== keepTokenHash) sessionRows.splice(i, 1);
        }
      },
    },
    permissions: {
      async listAll() {
        return rolePermissions;
      },
    },
  };

  return { repos, tables: { users: userRows, loginAttempts: attemptRows, sessions: sessionRows } };
}
