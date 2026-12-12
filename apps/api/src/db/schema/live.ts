import { LIVE_PROVIDERS } from '@coaching/types';
import {
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { classSessions, timetableSlots } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, id, ref, ts, updatedAt } from './columns';
import { materials } from './library';

/**
 * Meeting links for online classes. One on a weekly timetable slot covers every class of it;
 * one on a single class overrides the slot's for that day.
 */
export const liveLinks = mysqlTable(
  'live_links',
  {
    id: id(),
    slotId: ref('slot_id').references(() => timetableSlots.id, { onDelete: 'cascade' }),
    sessionId: ref('session_id').references(() => classSessions.id, { onDelete: 'cascade' }),
    provider: mysqlEnum('provider', LIVE_PROVIDERS).notNull(),
    url: varchar('url', { length: 500 }).notNull(),
    passcode: varchar('passcode', { length: 50 }),
    autoAttendance: boolean('auto_attendance').notNull().default(true),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('live_links_slot_uq').on(t.slotId),
    uniqueIndex('live_links_session_uq').on(t.sessionId),
  ],
);

/** Who tapped Join for an online class, per student. */
export const liveJoins = mysqlTable(
  'live_joins',
  {
    id: id(),
    sessionId: ref('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    /** The account that tapped Join (the student, or a parent on a shared phone). */
    userId: ref('user_id').references(() => users.id, { onDelete: 'set null' }),
    firstJoinAt: ts('first_join_at').notNull(),
    lastJoinAt: ts('last_join_at').notNull(),
    joins: int('joins').notNull().default(1),
  },
  (t) => [
    uniqueIndex('live_joins_session_student_uq').on(t.sessionId, t.studentId),
    index('live_joins_student_idx').on(t.studentId),
  ],
);

/** What the background jobs have done for each online class, so they do it once. */
export const liveSessionLog = mysqlTable('live_session_log', {
  sessionId: ref('session_id')
    .primaryKey()
    .references(() => classSessions.id, { onDelete: 'cascade' }),
  remindedAt: ts('reminded_at'),
  autoMarkedAt: ts('auto_marked_at'),
  /** Set once the class's attendance was looked at, whether or not joins filled it. */
  attendanceCheckedAt: ts('attendance_checked_at'),
  recordingMaterialId: ref('recording_material_id').references(() => materials.id, {
    onDelete: 'set null',
  }),
});
