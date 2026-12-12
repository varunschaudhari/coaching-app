import { PTM_MODES, PTM_SLOT_STATUSES, PTM_STATUSES } from '@coaching/types';
import {
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { batches } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, day, id, ref, ts, updatedAt } from './columns';

/** A parent-teacher meeting day. Times are 'HH:MM' in India time. */
export const ptmEvents = mysqlTable(
  'ptm_events',
  {
    id: id(),
    title: varchar('title', { length: 120 }).notNull(),
    date: day('date').notNull(),
    startTime: varchar('start_time', { length: 5 }).notNull(),
    endTime: varchar('end_time', { length: 5 }).notNull(),
    slotMinutes: int('slot_minutes').notNull(),
    gapMinutes: int('gap_minutes').notNull().default(0),
    mode: mysqlEnum('mode', PTM_MODES).notNull().default('in_person'),
    location: varchar('location', { length: 300 }),
    notes: text('notes'),
    status: mysqlEnum('status', PTM_STATUSES).notNull().default('draft'),
    cancelReason: varchar('cancel_reason', { length: 300 }),
    publishedAt: ts('published_at'),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('ptm_events_date_idx').on(t.date)],
);

export const ptmEventBatches = mysqlTable(
  'ptm_event_batches',
  {
    eventId: ref('event_id')
      .notNull()
      .references(() => ptmEvents.id, { onDelete: 'cascade' }),
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.batchId] })],
);

export const ptmEventTeachers = mysqlTable(
  'ptm_event_teachers',
  {
    eventId: ref('event_id')
      .notNull()
      .references(() => ptmEvents.id, { onDelete: 'cascade' }),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.teacherId] }),
    index('ptm_event_teachers_teacher_idx').on(t.teacherId),
  ],
);

/** One teacher's slot. A booked slot names the student and the parent who booked it. */
export const ptmSlots = mysqlTable(
  'ptm_slots',
  {
    id: id(),
    eventId: ref('event_id')
      .notNull()
      .references(() => ptmEvents.id, { onDelete: 'cascade' }),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id),
    startTime: varchar('start_time', { length: 5 }).notNull(),
    endTime: varchar('end_time', { length: 5 }).notNull(),
    status: mysqlEnum('status', PTM_SLOT_STATUSES).notNull().default('open'),
    studentId: ref('student_id').references(() => students.id, { onDelete: 'set null' }),
    bookedBy: ref('booked_by').references(() => users.id, { onDelete: 'set null' }),
    bookedAt: ts('booked_at'),
    note: varchar('note', { length: 300 }),
    attended: boolean('attended'),
    outcome: text('outcome'),
    remindedAt: ts('reminded_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('ptm_slots_teacher_time_uq').on(t.eventId, t.teacherId, t.startTime),
    index('ptm_slots_student_idx').on(t.studentId),
  ],
);
