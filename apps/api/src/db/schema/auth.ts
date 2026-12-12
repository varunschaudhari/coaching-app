import {
  boolean,
  char,
  datetime,
  index,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { createdAt, id, ref } from './columns';

const userId = () => ref('user_id');

export const users = mysqlTable(
  'users',
  {
    id: id(),
    name: varchar('name', { length: 120 }).notNull(),
    /** E.164, e.g. +919876543210. */
    phone: varchar('phone', { length: 16 }).notNull(),
    /** A role name from role_permissions; kept as text so new roles need no migration. */
    role: varchar('role', { length: 32 }).notNull(),
    /** scrypt hash. Null until an admin issues a one-time password. */
    passwordHash: varchar('password_hash', { length: 255 }),
    /** Set when an admin issues a one-time password; cleared when the person picks their own. */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    passwordChangedAt: datetime('password_changed_at', { mode: 'date', fsp: 3 }),
    lastLoginAt: datetime('last_login_at', { mode: 'date', fsp: 3 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 })
      .notNull()
      .$defaultFn(() => new Date())
      .$onUpdateFn(() => new Date()),
  },
  (t) => [uniqueIndex('users_phone_uq').on(t.phone), index('users_role_idx').on(t.role)],
);

export const rolePermissions = mysqlTable(
  'role_permissions',
  {
    role: varchar('role', { length: 32 }).notNull(),
    permission: varchar('permission', { length: 64 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.role, t.permission] })],
);

/**
 * Sign-in tries, for rate limiting. Kept for a day; the cron job clears older rows.
 * scope 'app' is the staff and family sign-in, 'scholarship' the scholarship test page.
 */
export const loginAttempts = mysqlTable(
  'login_attempts',
  {
    id: id(),
    scope: varchar('scope', { length: 16 }).notNull(),
    phone: varchar('phone', { length: 16 }).notNull(),
    ip: varchar('ip', { length: 45 }),
    success: boolean('success').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('login_attempts_phone_idx').on(t.scope, t.phone, t.createdAt),
    index('login_attempts_ip_idx').on(t.scope, t.ip, t.createdAt),
  ],
);

export const sessions = mysqlTable(
  'sessions',
  {
    id: id(),
    userId: userId()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** SHA-256 of the session token; the token itself is never stored. */
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    userAgent: varchar('user_agent', { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_uq').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
  ],
);
