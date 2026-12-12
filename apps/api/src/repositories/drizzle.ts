import { isRole } from '@coaching/types';
import { and, asc, desc, eq, gt, gte, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { otpCodes, rolePermissions, sessions, users } from '../db/schema';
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
          return { ...input, id: inserted.id, isActive: true };
        } catch (error) {
          if (isDuplicateKey(error)) throw new PhoneTakenError();
          throw error;
        }
      },
    },

    otps: {
      async create(input) {
        await db.insert(otpCodes).values(input);
      },
      async listCreatedSince(phone, since) {
        const rows = await db
          .select({ createdAt: otpCodes.createdAt })
          .from(otpCodes)
          .where(and(eq(otpCodes.phone, phone), gte(otpCodes.createdAt, since)))
          .orderBy(asc(otpCodes.createdAt));
        return rows.map((r) => r.createdAt);
      },
      async findLatestUsable(phone, now) {
        const [row] = await db
          .select()
          .from(otpCodes)
          .where(
            and(
              eq(otpCodes.phone, phone),
              isNull(otpCodes.consumedAt),
              gt(otpCodes.expiresAt, now),
            ),
          )
          .orderBy(desc(otpCodes.createdAt), desc(otpCodes.id))
          .limit(1);
        return row ?? null;
      },
      async tryUseAttempt(id, maxAttempts) {
        const result = await db
          .update(otpCodes)
          .set({ attempts: sql`${otpCodes.attempts} + 1` })
          .where(and(eq(otpCodes.id, id), lt(otpCodes.attempts, maxAttempts)));
        return affectedRows(result) === 1;
      },
      async markConsumed(id, at) {
        const result = await db
          .update(otpCodes)
          .set({ consumedAt: at })
          .where(and(eq(otpCodes.id, id), isNull(otpCodes.consumedAt)));
        return affectedRows(result) === 1;
      },
      async consumeAllForPhone(phone, at) {
        await db
          .update(otpCodes)
          .set({ consumedAt: at })
          .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt)));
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
    },

    permissions: {
      async listAll() {
        return db.select().from(rolePermissions);
      },
    },
  };
}
