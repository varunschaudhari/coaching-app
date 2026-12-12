import { index, mysqlEnum, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { classSessions } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, id, ref, ts, updatedAt } from './columns';

/** One row per student per class. */
export const attendance = mysqlTable(
  'attendance',
  {
    id: id(),
    sessionId: ref('session_id')
      .notNull()
      .references(() => classSessions.id, { onDelete: 'cascade' }),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: mysqlEnum('status', ['present', 'absent', 'late', 'excused']).notNull(),
    note: varchar('note', { length: 200 }),
    markedBy: ref('marked_by').references(() => users.id, { onDelete: 'set null' }),
    /** When parents were told about an absence, so they are told once. */
    alertedAt: ts('alerted_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('attendance_session_student_uq').on(t.sessionId, t.studentId),
    index('attendance_student_idx').on(t.studentId),
  ],
);

/** Who first saved attendance for a class, and when. */
export const attendanceSheets = mysqlTable('attendance_sheets', {
  sessionId: ref('session_id')
    .primaryKey()
    .references(() => classSessions.id, { onDelete: 'cascade' }),
  markedBy: ref('marked_by').references(() => users.id, { onDelete: 'set null' }),
  markedAt: ts('marked_at').notNull(),
  updatedAt: updatedAt(),
});
