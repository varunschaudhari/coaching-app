import { isRole } from '@coaching/types';
import { and, asc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { loginAttempts, rolePermissions, sessions, users } from '../db/schema';
import { PhoneTakenError, type Repositories, type UserRecord } from './types';

type UserRow = typeof users.$inferSelect;

function toUser(row: UserRow): UserRecord {
  if (!isRole(row.role)) throw new Error(`User ${row.id} has unknown role "${row.role}"`);
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    role: row.role,
    passwordHash: row.passwordHash,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt,
    isActive: row.isActive,
  };
}

function affectedRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  return (header as { affectedRows?: number }).affectedRows ?? 0;
}

function isDuplicateKey(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code === 'ER_DUP_ENTRY' || e.cause?.code === 'ER_DUP_ENTRY';
}

export function createDrizzleRepositories(db: Database): Repositories {
  return {
    users: {
      async findByPhone(phone) {
        const [row] = await db.select().from(users).where(eq(users.phone, phone)).limit(1);
        return row ? toUser(row) : null;
      },
      async findById(id) {
        const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
        return row ? toUser(row) : null;
      },
      async list() {
        const rows = await db.select().from(users).orderBy(asc(users.name));
        return rows.map(toUser);
      },
      async create(input) {
        try {
          const [inserted] = await db.insert(users).values(input).$returningId();
          if (!inserted) throw new Error('Insert returned no id');
          return { ...input, id: inserted.id, isActive: true, lastLoginAt: null };
        } catch (error) {
          if (isDuplicateKey(error)) throw new PhoneTakenError();
          throw error;
        }
      },
      async update(id, patch) {
        try {
          await db.update(users).set(patch).where(eq(users.id, id));
        } catch (error) {
          if (isDuplicateKey(error)) throw new PhoneTakenError();
          throw error;
        }
      },
    },

    loginAttempts: {
      async record(input) {
        await db.insert(loginAttempts).values({ ...input, ip: input.ip?.slice(0, 45) ?? null });
      },
      async countFailures(scope, by, value, since) {
        const column = by === 'phone' ? loginAttempts.phone : loginAttempts.ip;
        const [row] = await db
          .select({ n: sql<number>`count(*)` })
          .from(loginAttempts)
          .where(
            and(
              eq(loginAttempts.scope, scope),
              eq(column, value),
              eq(loginAttempts.success, false),
              gte(loginAttempts.createdAt, since),
            ),
          );
        return Number(row?.n ?? 0);
      },
      async clearFailures(scope, phone) {
        await db
          .delete(loginAttempts)
          .where(
            and(
              eq(loginAttempts.scope, scope),
              eq(loginAttempts.phone, phone),
              eq(loginAttempts.success, false),
            ),
          );
      },
      async prune(before) {
        return affectedRows(
          await db.delete(loginAttempts).where(lt(loginAttempts.createdAt, before)),
        );
      },
    },

    sessions: {
      async create(input) {
        await db.insert(sessions).values(input);
      },
      async findByTokenHash(tokenHash) {
        const [row] = await db
          .select({
            id: sessions.id,
            userId: sessions.userId,
            tokenHash: sessions.tokenHash,
            expiresAt: sessions.expiresAt,
          })
          .from(sessions)
          .where(eq(sessions.tokenHash, tokenHash))
          .limit(1);
        return row ?? null;
      },
      async deleteByTokenHash(tokenHash) {
        await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
      },
      async deleteForUser(userId, keepTokenHash) {
        await db
          .delete(sessions)
          .where(
            keepTokenHash
              ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, keepTokenHash))
              : eq(sessions.userId, userId),
          );
      },
    },

    permissions: {
      async listAll() {
        return db.select().from(rolePermissions);
      },
    },
  };
}
