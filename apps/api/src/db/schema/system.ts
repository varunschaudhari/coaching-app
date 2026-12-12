import { index, int, mysqlTable, text, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { users } from './auth';
import { createdAt, id, jsonText, ref, ts, updatedAt } from './columns';

/** One row per settings group (institute, branding, fees …); values are validated JSON. */
export const settings = mysqlTable('settings', {
  key: varchar('key', { length: 64 }).primaryKey(),
  value: jsonText<unknown>('value').notNull(),
  updatedBy: ref('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
});

/** Who did what. Sensitive actions (fees, refunds, discounts, staff, settings) always write here. */
export const auditLogs = mysqlTable(
  'audit_logs',
  {
    id: id(),
    actorId: ref('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 64 }).notNull(),
    entity: varchar('entity', { length: 40 }).notNull(),
    entityId: varchar('entity_id', { length: 40 }),
    summary: varchar('summary', { length: 255 }).notNull(),
    data: jsonText<unknown>('data'),
    ip: varchar('ip', { length: 45 }),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_entity_idx').on(t.entity, t.entityId),
    index('audit_actor_idx').on(t.actorId),
    index('audit_created_idx').on(t.createdAt),
  ],
);

/**
 * Background work run by the cPanel cron (`node dist/cron.cjs` every few minutes):
 * reminders, alerts, bulk messages, result processing.
 */
export const jobs = mysqlTable(
  'jobs',
  {
    id: id(),
    type: varchar('type', { length: 64 }).notNull(),
    payload: jsonText<unknown>('payload').notNull(),
    /** pending | running | done | failed */
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    runAt: ts('run_at').notNull(),
    attempts: int('attempts').notNull().default(0),
    maxAttempts: int('max_attempts').notNull().default(5),
    lastError: text('last_error'),
    lockedBy: varchar('locked_by', { length: 64 }),
    lockedAt: ts('locked_at'),
    /** Stops the same job being queued twice (for example one reminder per due per day). */
    uniqueKey: varchar('unique_key', { length: 160 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('jobs_status_run_idx').on(t.status, t.runAt),
    uniqueIndex('jobs_unique_key_uq').on(t.uniqueKey),
  ],
);

export const notificationLogs = mysqlTable(
  'notification_logs',
  {
    id: id(),
    /** push | whatsapp | sms */
    channel: varchar('channel', { length: 16 }).notNull(),
    recipientUserId: ref('recipient_user_id').references(() => users.id, { onDelete: 'set null' }),
    to: varchar('to', { length: 255 }).notNull(),
    template: varchar('template', { length: 64 }).notNull(),
    params: jsonText<Record<string, string>>('params').notNull(),
    body: text('body').notNull(),
    /** queued | sent | failed | skipped */
    status: varchar('status', { length: 16 }).notNull().default('queued'),
    provider: varchar('provider', { length: 32 }).notNull(),
    providerMessageId: varchar('provider_message_id', { length: 128 }),
    error: varchar('error', { length: 500 }),
    /** Which notice or event caused it, for example notice:12 or due:40. */
    source: varchar('source', { length: 64 }),
    /** The language a push message was written in; null means English. */
    locale: varchar('locale', { length: 5 }),
    createdAt: createdAt(),
    sentAt: ts('sent_at'),
  },
  (t) => [
    index('notif_user_idx').on(t.recipientUserId),
    index('notif_source_idx').on(t.source),
    index('notif_created_idx').on(t.createdAt),
  ],
);

/** Each person's own choices, such as the language of the app and of push messages. */
export const userPreferences = mysqlTable('user_preferences', {
  userId: ref('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  locale: varchar('locale', { length: 5 }).notNull().default('en'),
  updatedAt: updatedAt(),
});

/** Expo push tokens from the three mobile apps. */
export const pushTokens = mysqlTable(
  'push_tokens',
  {
    id: id(),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: varchar('token', { length: 255 }).notNull(),
    platform: varchar('platform', { length: 16 }).notNull(),
    createdAt: createdAt(),
    lastSeenAt: ts('last_seen_at').notNull(),
  },
  (t) => [
    uniqueIndex('push_tokens_token_uq').on(t.token),
    index('push_tokens_user_idx').on(t.userId),
  ],
);
