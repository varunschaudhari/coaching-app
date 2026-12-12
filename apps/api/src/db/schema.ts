import {
  bigint,
  boolean,
  char,
  datetime,
  index,
  int,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

// All timestamps are stored in UTC (the pool sets timezone: 'Z').
const createdAt = () =>
  datetime('created_at', { mode: 'date', fsp: 3 })
    .notNull()
    .$defaultFn(() => new Date());

// Plain BIGINT UNSIGNED AUTO_INCREMENT; drizzle's serial() emits SQL that MariaDB rejects.
const id = () => bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey();
const userId = () => bigint('user_id', { mode: 'number', unsigned: true });

export const users = mysqlTable(
  'users',
  {
    id: id(),
    name: varchar('name', { length: 120 }).notNull(),
    /** E.164, e.g. +919876543210. */
    phone: varchar('phone', { length: 16 }).notNull(),
    /** A role name from role_permissions; kept as text so new roles need no migration. */
    role: varchar('role', { length: 32 }).notNull(),
    /** scrypt hash; only staff accounts have one. */
    passwordHash: varchar('password_hash', { length: 255 }),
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

export const otpCodes = mysqlTable(
  'otp_codes',
  {
    id: id(),
    phone: varchar('phone', { length: 16 }).notNull(),
    /** HMAC-SHA256 of phone + code; the code itself is never stored. */
    codeHash: char('code_hash', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    attempts: int('attempts').notNull().default(0),
    consumedAt: datetime('consumed_at', { mode: 'date', fsp: 3 }),
    requestIp: varchar('request_ip', { length: 45 }),
    createdAt: createdAt(),
  },
  (t) => [index('otp_codes_phone_created_idx').on(t.phone, t.createdAt)],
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
